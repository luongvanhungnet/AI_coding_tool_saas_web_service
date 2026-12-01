export const GENERATED_DATA_STORE_TS = `export interface FieldDef {
  name: string;
  label: string;
  type: 'string' | 'number' | 'boolean' | 'date' | 'select' | 'relation';
  required?: boolean;
  min?: number;
  max?: number;
  options?: string[];
  defaultValue?: string | number | boolean;
}

export interface CollectionDef {
  id: string;
  name: string;
  fields: FieldDef[];
  seedData: Array<Record<string, unknown>>;
}

export interface GeneratedProjectData {
  schemaVersion: string;
  presentation?: 'cinematic' | 'editorial' | 'minimal';
  demoPack?: string;
  productSeo?: boolean;
  demoCopy?: { headline: string; subtitle: string };
  story?: { title: string; description: string; highlights: Array<{ title: string; description: string }> };
  id: string;
  name: string;
  description: string;
  theme: {
    mode: 'light' | 'dark';
    primaryColor: string;
    accentColor: string;
    backgroundColor: string;
    surfaceColor: string;
    textColor: string;
    currency: string;
    locale: string;
    borderRadius: number;
  };
  features: string[];
  collections: CollectionDef[];
  pages: Array<{
    id: string;
    name: string;
    slug: string;
    icon?: string;
    rootComponentIds: string[];
    components: Record<string, unknown>;
  }>;
}

export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  const isNumeric = str !== '' && !Number.isNaN(Number(str)) && Number.isFinite(Number(str));
  const safe = !isNumeric && /^[=+\\-@\\t\\r]/.test(str) ? "'" + str : str;
  return /[",\\r\\n]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe;
}

export function parseCsvText(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') { cell += '"'; i += 1; }
        else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\\r') { if (input[i + 1] === '\\n') i += 1; row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (ch === '\\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell.length > 0 || row.length > 0) { row.push(cell); rows.push(row); }
  return rows;
}

export class LocalDataStore {
  private collections: CollectionDef[];
  private storageKey: string;
  private data: Record<string, Array<Record<string, unknown>>> = {};

  constructor(collections: CollectionDef[], appId: string) {
    this.collections = collections;
    this.storageKey = \`tf_app_\${appId}_data\`;
    this.load();
  }

  private load() {
    let persisted: Record<string, Array<Record<string, unknown>>> = {};
    try {
      const raw = localStorage.getItem(this.storageKey);
      if (raw) persisted = JSON.parse(raw);
    } catch {
      persisted = {};
    }
    for (const c of this.collections) {
      this.data[c.id] = Array.isArray(persisted[c.id])
        ? JSON.parse(JSON.stringify(persisted[c.id]))
        : JSON.parse(JSON.stringify(c.seedData || []));
    }
  }

  private persist() {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(this.data));
    } catch {
      // Ignore storage quota errors
    }
  }

  list(collectionId: string, opts?: { search?: string; filter?: { field: string; value: string } | null; sort?: { field: string; dir: 'asc' | 'desc' } | null }) {
    let rows = [...(this.data[collectionId] || [])];
    if (opts?.filter && opts.filter.value) {
      rows = rows.filter((r) => String(r[opts.filter!.field] ?? '').toLowerCase() === opts.filter!.value.toLowerCase());
    }
    if (opts?.search?.trim()) {
      const q = opts.search.trim().toLowerCase();
      rows = rows.filter((r) => Object.values(r).some((v) => String(v ?? '').toLowerCase().includes(q)));
    }
    if (opts?.sort) {
      const { field, dir } = opts.sort;
      const mult = dir === 'desc' ? -1 : 1;
      rows.sort((a, b) => {
        const av = a[field];
        const bv = b[field];
        if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * mult;
        return String(av ?? '').localeCompare(String(bv ?? '')) * mult;
      });
    }
    return rows;
  }

  create(collectionId: string, input: Record<string, unknown>, checkout?: { paymentMethod: string }): { ok: boolean; record?: Record<string, unknown>; error?: string } {
    const col = this.collections.find((c) => c.id === collectionId);
    if (!col) return { ok: false, error: 'Collection not found.' };
    const clean: Record<string, unknown> = {};
    for (const f of col.fields) {
      if (f.name === 'id') continue;
      let val = input[f.name];
      if ((val === undefined || val === null || val === '') && f.defaultValue !== undefined) val = f.defaultValue;
      if (f.required && (val === undefined || val === null || val === '')) {
        return { ok: false, error: \`\${f.label} is required.\` };
      }
      if (val !== undefined && val !== null && val !== '') {
        if (f.type === 'number') {
          const num = Number(val);
          if (Number.isNaN(num)) return { ok: false, error: \`\${f.label} must be a number.\` };
          if (f.min !== undefined && num < f.min) return { ok: false, error: \`\${f.label} must be >= \${f.min}.\` };
          clean[f.name] = num;
        } else if (f.type === 'boolean') {
          clean[f.name] = Boolean(val);
        } else {
          clean[f.name] = String(val);
        }
      }
    }
    const rec = {
      ...clean,
      ...checkout,
      id: \`rec_\${Date.now().toString(36)}_\${Math.random().toString(36).slice(2, 6)}\`,
      createdAt: clean.createdAt ?? new Date().toISOString().slice(0, 10),
    };
    this.data[collectionId] = [rec, ...(this.data[collectionId] || [])];
    this.persist();
    return { ok: true, record: rec };
  }

  update(collectionId: string, id: string, patch: Record<string, unknown>) {
    const rows = this.data[collectionId] || [];
    const idx = rows.findIndex((r) => String(r.id) === String(id));
    if (idx === -1) return { ok: false, error: 'Record not found.' };
    rows[idx] = { ...rows[idx], ...patch, id: rows[idx].id };
    this.persist();
    return { ok: true, record: rows[idx] };
  }

  remove(collectionId: string, id: string): boolean {
    const prev = this.data[collectionId] || [];
    const next = prev.filter((r) => String(r.id) !== String(id));
    if (next.length !== prev.length) {
      this.data[collectionId] = next;
      this.persist();
      return true;
    }
    return false;
  }

  aggregate(collectionId: string, field: string, op: 'sum' | 'avg' | 'count' | 'min' | 'max'): number {
    const rows = this.data[collectionId] || [];
    if (op === 'count') return rows.length;
    const nums = rows.map((r) => Number(r[field])).filter((n) => Number.isFinite(n));
    if (nums.length === 0) return 0;
    if (op === 'sum') return nums.reduce((a, b) => a + b, 0);
    if (op === 'avg') return nums.reduce((a, b) => a + b, 0) / nums.length;
    if (op === 'min') return Math.min(...nums);
    return Math.max(...nums);
  }

  groupAggregate(collectionId: string, groupField: string, valueField: string): Array<{ label: string; value: number }> {
    const rows = this.data[collectionId] || [];
    const map = new Map<string, number>();
    for (const r of rows) {
      const k = String(r[groupField] ?? 'Other') || 'Other';
      const n = Number(r[valueField] ?? 0);
      map.set(k, (map.get(k) ?? 0) + (Number.isFinite(n) ? n : 0));
    }
    return Array.from(map.entries()).map(([label, value]) => ({ label, value }));
  }

  exportCsv(collectionId: string): string {
    const col = this.collections.find((c) => c.id === collectionId);
    const rows = this.data[collectionId] || [];
    const headers = col ? col.fields.map((f) => f.name) : [];
    const lines = [headers.map(sanitizeCsvCell).join(',')];
    for (const r of rows) lines.push(headers.map((h) => sanitizeCsvCell(r[h])).join(','));
    return lines.join('\\n');
  }

  importCsv(collectionId: string, csvText: string): { imported: number; errors: string[] } {
    const parsed = parseCsvText(csvText);
    if (parsed.length < 2) return { imported: 0, errors: ['CSV has no data rows.'] };
    const headers = parsed[0].map((h) => h.trim());
    let imported = 0;
    const errors: string[] = [];
    for (let i = 1; i < parsed.length; i += 1) {
      const row = parsed[i];
      if (row.length === 1 && row[0].trim() === '') continue;
      const obj: Record<string, unknown> = {};
      headers.forEach((h, idx) => { if (h) obj[h] = row[idx] ?? ''; });
      const res = this.create(collectionId, obj);
      if (res.ok) imported += 1;
      else if (res.error) errors.push(res.error);
    }
    return { imported, errors };
  }

  exportBackup(): string {
    return JSON.stringify({ exportedAt: new Date().toISOString(), data: this.data }, null, 2);
  }

  restoreBackup(jsonText: string): { ok: boolean; error?: string } {
    try {
      const parsed = JSON.parse(jsonText);
      if (!parsed?.data) return { ok: false, error: 'Invalid backup file.' };
      for (const c of this.collections) {
        if (Array.isArray(parsed.data[c.id])) this.data[c.id] = parsed.data[c.id];
      }
      this.persist();
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Invalid JSON' };
    }
  }
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: string;
  createdAt: string;
}

interface StoredUser extends AuthUser {
  saltHex: string;
  hashHex: string;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function equalHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hashPw(pw: string, salt?: Uint8Array): Promise<{ saltHex: string; hashHex: string }> {
  const actualSalt = salt ?? crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: actualSalt as BufferSource, iterations: 10000, hash: 'SHA-256' }, key, 256);
  return { saltHex: bytesToHex(actualSalt), hashHex: bytesToHex(new Uint8Array(bits)) };
}

export class LocalAuthStore {
  private usersKey: string;
  private sessionKey: string;
  private users: StoredUser[] = [];
  private user: AuthUser | null = null;

  constructor(appId: string) {
    this.usersKey = \`tf_app_\${appId}_auth_users\`;
    this.sessionKey = \`tf_app_\${appId}_auth_session\`;
    try { this.users = JSON.parse(localStorage.getItem(this.usersKey) || '[]'); } catch { this.users = []; }
    try {
      const s = JSON.parse(localStorage.getItem(this.sessionKey) || 'null');
      const m = s?.userId ? this.users.find((u) => u.id === s.userId) : null;
      this.user = m ? { id: m.id, name: m.name, email: m.email, role: m.role, createdAt: m.createdAt } : null;
    } catch { this.user = null; }
  }

  getCurrentUser(): AuthUser | null { return this.user; }

  async ensureDemoUser(demo: { name: string; email: string; password: string; role?: string }) {
    const email = demo.email.trim().toLowerCase();
    if (!email.includes('@') || demo.password.length < 6 || this.users.some((u) => u.email === email)) return;
    const { saltHex, hashHex } = await hashPw(demo.password);
    this.users.push({ id: \`usr_demo_\${Date.now().toString(36)}\`, name: demo.name || 'Demo User', email, role: demo.role || 'user', createdAt: new Date().toISOString().slice(0, 10), saltHex, hashHex });
    try { localStorage.setItem(this.usersKey, JSON.stringify(this.users)); } catch {}
  }

  async register(input: { name: string; email: string; password: string; role?: string }): Promise<{ ok: boolean; user?: AuthUser; error?: string }> {
    const email = input.email.trim().toLowerCase();
    if (!input.name.trim()) return { ok: false, error: 'Full name is required.' };
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) return { ok: false, error: 'Valid email required.' };
    if (input.password.length < 6) return { ok: false, error: 'Password must be at least 6 characters.' };
    if (this.users.some((u) => u.email === email)) return { ok: false, error: 'Email already registered.' };
    const { saltHex, hashHex } = await hashPw(input.password);
    const rec: StoredUser = { id: \`usr_\${Date.now().toString(36)}\`, name: input.name.trim(), email, role: input.role || 'user', createdAt: new Date().toISOString().slice(0, 10), saltHex, hashHex };
    this.users.push(rec);
    this.user = { id: rec.id, name: rec.name, email: rec.email, role: rec.role, createdAt: rec.createdAt };
    try {
      localStorage.setItem(this.usersKey, JSON.stringify(this.users));
      localStorage.setItem(this.sessionKey, JSON.stringify({ userId: rec.id }));
    } catch {}
    return { ok: true, user: this.user };
  }

  async login(emailRaw: string, password: string): Promise<{ ok: boolean; user?: AuthUser; error?: string }> {
    const email = emailRaw.trim().toLowerCase();
    const found = this.users.find((u) => u.email === email);
    if (!found) return { ok: false, error: 'Invalid email or password.' };
    const cand = await hashPw(password, hexToBytes(found.saltHex));
    if (!equalHex(cand.hashHex, found.hashHex)) return { ok: false, error: 'Invalid email or password.' };
    this.user = { id: found.id, name: found.name, email: found.email, role: found.role, createdAt: found.createdAt };
    try { localStorage.setItem(this.sessionKey, JSON.stringify({ userId: found.id })); } catch {}
    return { ok: true, user: this.user };
  }

  logout() {
    this.user = null;
    try { localStorage.removeItem(this.sessionKey); } catch {}
  }
}

export interface CartDeal {
  id: string;
  unitPrice: number;
}

export interface CartItem {
  productId: string;
  title: string;
  sku?: string;
  price: number;
  quantity: number;
  flashSaleId?: string;
}

export interface CartTotals {
  itemCount: number;
  subtotal: number;
  discount: number;
  shipping: number;
  tax: number;
  total: number;
  couponCode: string | null;
}

export interface CheckoutInput {
  customerName: string;
  customerEmail: string;
  shippingAddress: string;
  paymentMethod?: string;
  taxRate?: number;
  shippingFee?: number;
  freeShippingMin?: number;
}

export class LocalCommerceStore {
  private data: LocalDataStore;
  private key: string;
  private state: { cart: CartItem[]; wishlist: string[]; couponCode: string | null } = { cart: [], wishlist: [], couponCode: null };

  constructor(data: LocalDataStore, appId: string) {
    this.data = data;
    this.key = \`tf_app_\${appId}_cart\`;
    try {
      const parsed = JSON.parse(localStorage.getItem(this.key) || 'null');
      if (parsed) {
        this.state = {
          cart: Array.isArray(parsed.cart) ? parsed.cart : [],
          wishlist: Array.isArray(parsed.wishlist) ? parsed.wishlist : [],
          couponCode: typeof parsed.couponCode === 'string' ? parsed.couponCode : null,
        };
      }
    } catch {}
  }

  private save() {
    try { localStorage.setItem(this.key, JSON.stringify(this.state)); } catch {}
  }

  getCart(): CartItem[] { return [...this.state.cart]; }
  getWishlist(): string[] { return [...this.state.wishlist]; }
  getAppliedCoupon(): string | null { return this.state.couponCode; }

  private findProd(id: string) {
    return this.data.list('products').find((p) => String(p.id) === String(id));
  }

  private stockOf(p: Record<string, unknown>): number {
    const raw = p.stock ?? p.quantity;
    return raw === undefined ? 999 : Math.max(0, Math.floor(Number(raw)));
  }

  addToCart(productId: string, qty = 1, deal?: CartDeal): { ok: boolean; error?: string } {
    const p = this.findProd(productId);
    if (!p) return { ok: false, error: 'Product not found.' };
    const avail = this.stockOf(p);
    const ex = this.state.cart.find((c) => c.productId === productId);
    const next = (ex?.quantity || 0) + Math.max(1, Math.floor(qty));
    if (next > avail) return { ok: false, error: \`Only \${avail} left in stock.\` };
    const item: CartItem = ex ?? { productId, title: String(p.name || p.title || 'Product'), sku: p.sku ? String(p.sku) : undefined, price: Number(p.price || 0), quantity: next };
    item.quantity = next;
    if (deal && Number.isFinite(deal.unitPrice) && deal.unitPrice >= 0) {
      item.flashSaleId = deal.id;
      item.price = deal.unitPrice;
    }
    if (!ex) this.state.cart.push(item);
    this.save();
    return { ok: true };
  }

  updateQuantity(productId: string, qty: number) {
    if (qty <= 0) { this.remove(productId); return; }
    const item = this.state.cart.find((c) => c.productId === productId);
    if (!item) return;
    const p = this.findProd(productId);
    item.quantity = Math.min(Math.floor(qty), p ? Math.max(1, this.stockOf(p)) : Math.floor(qty));
    this.save();
  }

  remove(productId: string) {
    this.state.cart = this.state.cart.filter((c) => c.productId !== productId);
    if (this.state.cart.length === 0) this.state.couponCode = null;
    this.save();
  }

  clear() {
    this.state.cart = [];
    this.state.couponCode = null;
    this.save();
  }

  toggleWishlist(productId: string): boolean {
    if (this.state.wishlist.includes(productId)) {
      this.state.wishlist = this.state.wishlist.filter((x) => x !== productId);
      this.save();
      return false;
    }
    this.state.wishlist.push(productId);
    this.save();
    return true;
  }

  applyCoupon(raw: string): { ok: boolean; error?: string } {
    const code = raw.trim().toUpperCase();
    const found = this.data.list('coupons').find((c) => String(c.code || '').toUpperCase() === code && c.active !== false);
    if (!found) return { ok: false, error: \`Promo code "\${code}" invalid or inactive.\` };
    const sub = this.state.cart.reduce((s, i) => s + i.price * i.quantity, 0);
    if (sub < Number(found.minOrder || 0)) return { ok: false, error: \`Minimum order $\${Number(found.minOrder)} required.\` };
    this.state.couponCode = code;
    this.save();
    return { ok: true };
  }

  removeCoupon() { this.state.couponCode = null; this.save(); }

  totals(opts?: { taxRate?: number; shippingFee?: number; freeShippingMin?: number }): CartTotals {
    const taxRate = opts?.taxRate ?? 0.08;
    const shippingFee = opts?.shippingFee ?? 10;
    const freeMin = opts?.freeShippingMin ?? 100;
    let itemCount = 0; let subtotal = 0;
    for (const i of this.state.cart) {
      const lp = this.findProd(i.productId);
      itemCount += i.quantity;
      subtotal += (lp ? Number(lp.price ?? i.price) : i.price) * i.quantity;
    }
    subtotal = Math.round(subtotal * 100) / 100;
    let discount = 0;
    const code = this.state.couponCode;
    if (code && subtotal > 0) {
      const f = this.data.list('coupons').find((c) => String(c.code || '').toUpperCase() === code && c.active !== false);
      if (f && subtotal >= Number(f.minOrder || 0)) {
        discount = String(f.type || 'percent') === 'fixed' ? Math.min(subtotal, Number(f.value || 0)) : Math.min(subtotal, subtotal * (Number(f.value || 0) / 100));
      }
    }
    discount = Math.round(discount * 100) / 100;
    const after = Math.max(0, subtotal - discount);
    const shipping = subtotal === 0 ? 0 : after >= freeMin ? 0 : shippingFee;
    const tax = Math.round(after * taxRate * 100) / 100;
    return { itemCount, subtotal, discount, shipping, tax, total: Math.round((after + shipping + tax) * 100) / 100, couponCode: code };
  }

  placeOrder(input: CheckoutInput): { ok: boolean; order?: Record<string, unknown>; error?: string } {
    if (this.state.cart.length === 0) return { ok: false, error: 'Cart is empty.' };
    if (!input.customerName.trim() || !input.customerEmail.includes('@') || !input.shippingAddress.trim()) {
      return { ok: false, error: 'Complete name, valid email, and shipping address.' };
    }
    for (const i of this.state.cart) {
      const p = this.findProd(i.productId);
      if (!p || this.stockOf(p) < i.quantity) return { ok: false, error: \`Insufficient stock for \${i.title}.\` };
    }
    const t = this.totals(input);
    for (const i of this.state.cart) {
      const p = this.findProd(i.productId)!;
      const sf = 'stock' in p ? 'stock' : 'quantity';
      this.data.update('products', i.productId, { [sf]: this.stockOf(p) - i.quantity });
    }
    const paymentMethod = input.paymentMethod || 'Credit Card';
    const created = this.data.create('orders', {
      orderNumber: \`ORD-\${Date.now().toString(36).toUpperCase().slice(-6)}\`,
      customerName: input.customerName.trim(),
      customerEmail: input.customerEmail.trim().toLowerCase(),
      shippingAddress: input.shippingAddress.trim(),
      paymentMethod,
      itemsSummary: this.state.cart.map((i) => \`\${i.quantity}x \${i.title}\`).join(', '),
      total: t.total,
      status: /cash|bank/i.test(paymentMethod) ? 'Pending' : 'Paid',
      createdAt: new Date().toISOString().slice(0, 10),
    }, { paymentMethod });
    if (!created.ok) return { ok: false, error: created.error };
    this.clear();
    return { ok: true, order: created.record };
  }
}
`;

export const GENERATED_APP_RUNTIME_TSX = `import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AuthUser, CartDeal, CartItem, CartTotals, CheckoutInput, GeneratedProjectData, LocalAuthStore, LocalCommerceStore, LocalDataStore } from './dataStore';
import { PROJECT_DATA } from '../projectData';

export interface ComponentNode {
  id: string;
  templateId: string;
  parentId: string | null;
  childIds: string[];
  props: Record<string, unknown>;
  style: Record<string, string | undefined>;
  dataBinding?: {
    collectionId?: string;
    field?: string;
    aggregation?: 'sum' | 'avg' | 'count' | 'min' | 'max';
    groupByField?: string;
  };
  events: Array<{
    id: string;
    event: string;
    actions: Array<{ id: string; type: string; params: Record<string, unknown>; targetComponentId?: string }>;
  }>;
}

export interface PageDef {
  id: string;
  name: string;
  slug: string;
  icon?: string;
  rootComponentIds: string[];
  components: Record<string, ComponentNode>;
}

export interface RuntimeAPI {
  project: GeneratedProjectData;
  activePageId: string;
  navigate: (pageIdOrName: string) => void;
  openModal: (id: string) => void;
  closeModal: (id?: string) => void;
  isModalOpen: (id: string) => boolean;
  createRecord: (collectionId: string, record: Record<string, unknown>) => { ok: boolean; record?: Record<string, unknown>; error?: string };
  updateRecord: (collectionId: string, id: string, patch: Record<string, unknown>) => { ok: boolean; error?: string };
  deleteRecord: (collectionId: string, id: string) => boolean;
  getRecords: (collectionId: string) => Array<Record<string, unknown>>;
  aggregate: (collectionId: string, field: string, op: 'sum' | 'avg' | 'count' | 'min' | 'max') => number;
  groupAggregate: (collectionId: string, groupField: string, valueField: string) => Array<{ label: string; value: number }>;
  showNotification: (message: string, variant?: 'info' | 'success' | 'warning' | 'error') => void;
  getVariable: (name: string) => unknown;
  setVariable: (name: string, value: unknown) => void;
  exportCsv: (collectionId: string) => string;
  importCsv: (collectionId: string, csvText: string) => { imported: number; errors: string[] };
  exportBackup: () => string;
  restoreBackup: (jsonText: string) => { ok: boolean; error?: string };
  getSearchQuery: (colId: string) => string;
  setSearchQuery: (colId: string, q: string) => void;
  getFilter: (colId: string) => { field: string; value: string } | null;
  setFilter: (colId: string, f: { field: string; value: string } | null) => void;
  getSort: (colId: string) => { field: string; dir: 'asc' | 'desc' } | null;
  setSort: (colId: string, s: { field: string; dir: 'asc' | 'desc' } | null) => void;
  getPageIndex: (colId: string) => number;
  setPageIndex: (colId: string, p: number) => void;
  triggerEvent: (comp: ComponentNode, event: string, payload?: Record<string, unknown>) => void;
  executeActionStep: (type: string, params: Record<string, unknown>, payload?: Record<string, unknown>) => void;
  currentUser: AuthUser | null;
  login: (email: string, password: string) => Promise<{ ok: boolean; user?: AuthUser; error?: string }>;
  register: (input: { name: string; email: string; password: string; role?: string }) => Promise<{ ok: boolean; user?: AuthUser; error?: string }>;
  logout: () => void;
  ensureDemoUser: (demo: { name: string; email: string; password: string; role?: string }) => Promise<void>;
  cart: CartItem[];
  wishlist: string[];
  appliedCoupon: string | null;
  selectedProductId: string | null;
  selectProduct: (id: string | null) => void;
  addToCart: (productId: string, quantity?: number, deal?: CartDeal) => { ok: boolean; error?: string };
  updateCartQuantity: (productId: string, quantity: number) => void;
  removeFromCart: (productId: string) => void;
  clearCart: () => void;
  toggleWishlist: (productId: string) => boolean;
  applyCoupon: (code: string) => { ok: boolean; error?: string };
  removeCoupon: () => void;
  getCartTotals: (opts?: { taxRate?: number; shippingFee?: number; freeShippingMin?: number }) => CartTotals;
  vnpayEnabled: boolean;
  placeOrder: (input: CheckoutInput & { idempotencyKey?: string }) => Promise<{ ok: boolean; order?: Record<string, unknown>; paymentUrl?: string; error?: string }>;
  updateOrderStatus: (orderId: string, status: string) => Promise<{ ok: boolean; error?: string }>;
}

const RuntimeContext = createContext<RuntimeAPI | null>(null);

export function useRuntime(): RuntimeAPI {
  const ctx = useContext(RuntimeContext);
  if (!ctx) throw new Error('useRuntime must be inside RuntimeProvider');
  return ctx;
}

export function formatCurrency(value: number): string {
  const num = Number.isFinite(value) ? value : 0;
  try {
    return new Intl.NumberFormat(PROJECT_DATA.theme.locale || 'en-US', {
      style: 'currency',
      currency: PROJECT_DATA.theme.currency || 'USD',
      maximumFractionDigits: PROJECT_DATA.theme.currency === 'VND' || PROJECT_DATA.theme.currency === 'JPY' ? 0 : 2,
    }).format(num);
  } catch {
    return \`\${PROJECT_DATA.theme.currency || '$'} \${num.toFixed(2)}\`;
  }
}

export function triggerDownload(filename: string, text: string, mime = 'text/csv') {
  const blob = new Blob([text], { type: \`\${mime};charset=utf-8;\` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function productIdFromPath(): string | null {
  if (!PROJECT_DATA.productSeo || typeof window === 'undefined' || (window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()) return null;
  const match = window.location.pathname.match(/^\\/products\\/([^/]+)$/);
  if (!match?.[1]) return null;
  try { return decodeURIComponent(match[1]); } catch { return null; }
}

export const RuntimeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [initialProductId] = useState(productIdFromPath);
  const [activePageId, setActivePageId] = useState(() => {
    const detailPage = initialProductId && PROJECT_DATA.pages.find(page => Object.values(page.components).some(node => typeof node === 'object' && node !== null && 'templateId' in node && node.templateId === 'ecom.product_detail'));
    return (detailPage ? detailPage.id : PROJECT_DATA.pages[0]?.id) || 'page_1';
  });
  const [version, setVersion] = useState(0);
  const [openModals, setOpenModals] = useState<string[]>([]);
  const [toasts, setToasts] = useState<Array<{ id: string; message: string; variant: string }>>([]);
  const [vars, setVars] = useState<Record<string, unknown>>({});
  const [searches, setSearches] = useState<Record<string, string>>({});
  const [filters, setFilters] = useState<Record<string, { field: string; value: string } | null>>({});
  const [sorts, setSorts] = useState<Record<string, { field: string; dir: 'asc' | 'desc' } | null>>({});
  const [pages, setPages] = useState<Record<string, number>>({});

  const storeRef = useRef<LocalDataStore | null>(null);
  const authRef = useRef<LocalAuthStore | null>(null);
  const commerceRef = useRef<LocalCommerceStore | null>(null);
  if (!storeRef.current) {
    storeRef.current = new LocalDataStore(PROJECT_DATA.collections as any, PROJECT_DATA.id);
  }
  if (!authRef.current) {
    authRef.current = new LocalAuthStore(PROJECT_DATA.id);
  }
  if (!commerceRef.current) {
    commerceRef.current = new LocalCommerceStore(storeRef.current, PROJECT_DATA.id);
  }
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(() => authRef.current!.getCurrentUser());
  const [selectedProductId, setSelectedProductId] = useState<string | null>(initialProductId);
  const queryClient = useQueryClient();
  const [apiOnline, setApiOnline] = useState(false);
  const [vnpayEnabled, setVnpayEnabled] = useState(false);
  const [remoteData, setRemoteData] = useState<Record<string, Array<Record<string, unknown>>> | null>(null);

  const authTokenKey = \`tf_app_\${PROJECT_DATA.id}_token\`;
  const getToken = () => { try { return localStorage.getItem(authTokenKey); } catch { return null; } };
  const setToken = (t: string | null) => { try { if (t) localStorage.setItem(authTokenKey, t); else localStorage.removeItem(authTokenKey); } catch {} };

  const refreshFromServer = useCallback(async () => {
    try {
      const token = getToken();
      const data = await queryClient.fetchQuery({
        queryKey: ['store-bootstrap', PROJECT_DATA.id, token],
        retry: false,
        queryFn: async ({ signal }) => {
          const response = await fetch('/api/bootstrap', { signal, headers: token ? { Authorization: \`Bearer \${token}\` } : {} });
          if (!response.ok) throw new Error('Store API unavailable.');
          return await response.json();
        },
      });
      if (data?.collections) {
        setRemoteData(data.collections);
        setApiOnline(true);
        setVnpayEnabled(data.paymentConfig?.vnpayEnabled === true);
      }
      if (data?.user) setCurrentUser(data.user);
    } catch {
      // Static-only offline mode
    }
  }, [queryClient]);

  useEffect(() => { void refreshFromServer(); }, [refreshFromServer]);

  const bump = useCallback(() => setVersion((v) => v + 1), []);
  const showNotification = useCallback((message: string, variant: 'info' | 'success' | 'warning' | 'error' = 'info') => {
    const id = \`t_\${Date.now()}_\${Math.random().toString(36).slice(2, 5)}\`;
    setToasts((prev) => [...prev.slice(-3), { id, message, variant }]);
    window.setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3500);
  }, []);

  const navigate = useCallback((target: string) => {
    const found = PROJECT_DATA.pages.find(
      (p) => p.id === target || p.name.toLowerCase() === target.toLowerCase() || p.slug === target.toLowerCase(),
    );
    if (found) setActivePageId(found.id);
  }, []);

  const runtime = useMemo<RuntimeAPI>(() => {
    const store = storeRef.current!;
    const executeActionStep = (type: string, params: Record<string, unknown>, payload?: Record<string, unknown>) => {
      if (type === 'action.navigate') navigate(String(params.page || ''));
      else if (type === 'action.open_modal') setOpenModals((p) => [...p, String(params.modalId || '')]);
      else if (type === 'action.close_modal') setOpenModals((p) => (params.modalId ? p.filter((x) => x !== params.modalId) : p.slice(0, -1)));
      else if (type === 'action.show_notification') showNotification(String(params.message || 'Done'), (params.variant as any) || 'success');
      else if (type === 'action.update_variable') setVars((p) => ({ ...p, [String(params.variable || '')]: params.value }));
      else if (type === 'action.delete_record' && params.collectionId && (params.recordId || payload?.id)) {
        store.remove(String(params.collectionId), String(params.recordId || payload?.id));
        bump();
      } else if (type === 'action.export_data' && params.collectionId) {
        triggerDownload(\`\${params.collectionId}.csv\`, store.exportCsv(String(params.collectionId)));
      } else if (type === 'action.calculate_sum' && params.collectionId && params.field) {
        setVars((p) => ({ ...p, [String(params.variable || 'calculatedSum')]: store.aggregate(String(params.collectionId), String(params.field), 'sum') }));
      } else if (type === 'action.calculate_average' && params.collectionId && params.field) {
        setVars((p) => ({ ...p, [String(params.variable || 'calculatedAvg')]: store.aggregate(String(params.collectionId), String(params.field), 'avg') }));
      }
    };

    return {
      project: PROJECT_DATA,
      activePageId,
      navigate,
      openModal: (id) => setOpenModals((p) => (p.includes(id) ? p : [...p, id])),
      closeModal: (id) => setOpenModals((p) => (id ? p.filter((x) => x !== id) : p.slice(0, -1))),
      isModalOpen: (id) => openModals.includes(id),
      createRecord: (col, rec) => {
        if (apiOnline && (col === 'products' || col === 'coupons' || col === 'reviews')) {
          const token = getToken();
          void fetch(\`/api/\${col}\`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: \`Bearer \${token}\` } : {}) }, body: JSON.stringify(rec) }).then(() => refreshFromServer());
        }
        const r = store.create(col, rec); if (r.ok) bump(); return r;
      },
      updateRecord: (col, id, patch) => { const r = store.update(col, id, patch); if (r.ok) bump(); return r; },
      deleteRecord: (col, id) => { const ok = store.remove(col, id); if (ok) bump(); return ok; },
      getRecords: (col) => {
        if (apiOnline && remoteData && Array.isArray(remoteData[col])) {
          let rows = [...remoteData[col]];
          if (searches[col]?.trim()) {
            const q = searches[col].trim().toLowerCase();
            rows = rows.filter((r) => Object.values(r).some((v) => String(v ?? '').toLowerCase().includes(q)));
          }
          return rows;
        }
        return store.list(col, { search: searches[col], filter: filters[col], sort: sorts[col] });
      },
      aggregate: (col, f, op) => store.aggregate(col, f, op),
      groupAggregate: (col, g, v) => store.groupAggregate(col, g, v),
      showNotification,
      getVariable: (n) => vars[n],
      setVariable: (n, v) => setVars((p) => ({ ...p, [n]: v })),
      exportCsv: (col) => store.exportCsv(col),
      importCsv: (col, text) => { const r = store.importCsv(col, text); if (r.imported > 0) bump(); return r; },
      exportBackup: () => store.exportBackup(),
      restoreBackup: (text) => { const r = store.restoreBackup(text); if (r.ok) bump(); return r; },
      getSearchQuery: (col) => searches[col] ?? '',
      setSearchQuery: (col, q) => { setSearches((p) => ({ ...p, [col]: q })); setPages((p) => ({ ...p, [col]: 1 })); },
      getFilter: (col) => filters[col] ?? null,
      setFilter: (col, f) => { setFilters((p) => ({ ...p, [col]: f })); setPages((p) => ({ ...p, [col]: 1 })); },
      getSort: (col) => sorts[col] ?? null,
      setSort: (col, s) => setSorts((p) => ({ ...p, [col]: s })),
      getPageIndex: (col) => pages[col] ?? 1,
      setPageIndex: (col, p) => setPages((prev) => ({ ...prev, [col]: p })),
      triggerEvent: (comp, event, payload) => {
        const b = comp.events.find((e) => e.event === event);
        if (b) b.actions.forEach((a) => executeActionStep(a.type, a.params || {}, payload));
      },
      executeActionStep,
      currentUser,
      login: async (email, password) => {
        if (apiOnline) {
          const resp = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
          const data = await resp.json();
          if (!resp.ok || !data.ok) return { ok: false, error: data.error || 'Login failed.' };
          if (data.token) setToken(data.token);
          setCurrentUser(data.user);
          await refreshFromServer();
          return { ok: true, user: data.user };
        }
        const r = await authRef.current!.login(email, password);
        if (r.ok && r.user) { setCurrentUser(r.user); bump(); }
        return r;
      },
      register: async (input) => {
        if (apiOnline) {
          const resp = await fetch('/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
          const data = await resp.json();
          if (!resp.ok || !data.ok) return { ok: false, error: data.error || 'Registration failed.' };
          if (data.token) setToken(data.token);
          setCurrentUser(data.user);
          await refreshFromServer();
          return { ok: true, user: data.user };
        }
        const r = await authRef.current!.register(input);
        if (r.ok && r.user) { setCurrentUser(r.user); bump(); }
        return r;
      },
      logout: () => {
        const token = getToken();
        if (token) void fetch('/api/auth/logout', { method: 'POST', headers: { Authorization: 'Bearer ' + token }, keepalive: true }).catch(() => {});
        setToken(null);
        authRef.current?.logout();
        setCurrentUser(null);
        setRemoteData(prev => prev ? { ...prev, orders: [] } : prev);
        bump();
      },
      ensureDemoUser: async (demo) => { await authRef.current?.ensureDemoUser(demo); },
      cart: commerceRef.current!.getCart(),
      wishlist: commerceRef.current!.getWishlist(),
      appliedCoupon: commerceRef.current!.getAppliedCoupon(),
      selectedProductId,
      selectProduct: (id) => setSelectedProductId(id),
      addToCart: (pid, qty = 1, deal) => {
        const res = commerceRef.current!.addToCart(pid, qty, deal);
        if (res.ok) bump();
        return res;
      },
      updateCartQuantity: (pid, qty) => { commerceRef.current!.updateQuantity(pid, qty); bump(); },
      removeFromCart: (pid) => { commerceRef.current!.remove(pid); bump(); },
      clearCart: () => { commerceRef.current!.clear(); bump(); },
      toggleWishlist: (pid) => { const added = commerceRef.current!.toggleWishlist(pid); bump(); return added; },
      applyCoupon: (code) => { const r = commerceRef.current!.applyCoupon(code); if (r.ok) bump(); return r; },
      removeCoupon: () => { commerceRef.current!.removeCoupon(); bump(); },
      getCartTotals: (opts) => commerceRef.current!.totals(opts),
      vnpayEnabled,
      placeOrder: async (input) => {
        if (apiOnline) {
          const token = getToken();
          const resp = await fetch('/api/orders', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: \`Bearer \${token}\` } : {}) },
            body: JSON.stringify({
              ...input,
              couponCode: commerceRef.current!.getAppliedCoupon(),
              items: commerceRef.current!.getCart().map(({ productId, quantity, flashSaleId }) => ({ productId, quantity, flashSaleId })),
            }),
          });
          const data = await resp.json();
          if (!resp.ok || !data.ok) return { ok: false, error: data.error || 'Checkout failed.' };
          commerceRef.current!.clear();
          await refreshFromServer();
          return { ok: true, order: data.order, paymentUrl: typeof data.paymentUrl === 'string' ? data.paymentUrl : undefined };
        }
        if (commerceRef.current!.getCart().some(item => item.flashSaleId)) return { ok: false, error: 'Connect to the store to validate your flash sale.' };
        const r = commerceRef.current!.placeOrder(input);
        if (r.ok) bump();
        return r;
      },
      updateOrderStatus: async (orderId, status) => {
        if (apiOnline) {
          const token = getToken();
          const resp = await fetch(\`/api/orders/\${encodeURIComponent(orderId)}/status\`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: \`Bearer \${token}\` } : {}) },
            body: JSON.stringify({ status }),
          });
          const data = await resp.json();
          if (!resp.ok || !data.ok) return { ok: false, error: data.error || 'Status update failed.' };
          await refreshFromServer();
          return { ok: true };
        }
        const r = store.update('orders', orderId, { status });
        if (r.ok) bump();
        return r;
      },
    };
  }, [activePageId, apiOnline, bump, currentUser, filters, navigate, openModals, pages, refreshFromServer, remoteData, searches, selectedProductId, showNotification, sorts, vars, version, vnpayEnabled]);

  return (
    <RuntimeContext.Provider value={runtime}>
      {children}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2">
          {toasts.map((t) => (
            <div key={t.id} className={\`px-4 py-2.5 rounded-lg text-sm font-medium shadow-lg text-white \${t.variant === 'error' ? 'bg-red-600' : t.variant === 'success' ? 'bg-emerald-600' : 'bg-slate-900'}\`}>
              {t.message}
            </div>
          ))}
        </div>
      )}
    </RuntimeContext.Provider>
  );
};
`;
