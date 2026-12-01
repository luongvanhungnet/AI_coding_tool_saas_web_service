import { MemoryStorageAdapter, type StorageAdapter } from '../data/store.js';
import type { AuthUser } from '../registry/types.js';
import { deepClone, sanitizeText } from '../security/validators.js';

interface StoredAuthRecord extends AuthUser {
  saltHex: string;
  hashHex: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function hashPassword(password: string, salt?: Uint8Array): Promise<{ saltHex: string; hashHex: string }> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('WebCrypto subtle API is unavailable in this environment.');
  }
  const actualSalt = salt ?? globalThis.crypto.getRandomValues(new Uint8Array(16));
  const enc = new TextEncoder().encode(password);
  const keyMaterial = await subtle.importKey('raw', enc, 'PBKDF2', false, ['deriveBits']);
  const derived = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: actualSalt as BufferSource,
      iterations: 10000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256,
  );
  return {
    saltHex: toHex(actualSalt),
    hashHex: toHex(new Uint8Array(derived)),
  };
}

function stripHash(rec: StoredAuthRecord): AuthUser {
  return {
    id: rec.id,
    name: rec.name,
    email: rec.email,
    role: rec.role,
    createdAt: rec.createdAt,
  };
}

export class LocalAuthEngine {
  private storage: StorageAdapter;
  private usersKey: string;
  private sessionKey: string;
  private users: StoredAuthRecord[] = [];
  private currentUser: AuthUser | null = null;

  constructor(options: { namespace: string; storage?: StorageAdapter }) {
    this.storage = options.storage ?? new MemoryStorageAdapter();
    this.usersKey = `tf_auth_${options.namespace}_users`;
    this.sessionKey = `tf_auth_${options.namespace}_session`;
    this.load();
  }

  private load(): void {
    try {
      const rawUsers = this.storage.getItem(this.usersKey);
      this.users = rawUsers ? (JSON.parse(rawUsers) as StoredAuthRecord[]) : [];
      if (!Array.isArray(this.users)) this.users = [];
    } catch {
      this.users = [];
    }

    try {
      const rawSession = this.storage.getItem(this.sessionKey);
      if (rawSession) {
        const parsed = JSON.parse(rawSession) as { userId?: string };
        const matched = this.users.find((u) => u.id === parsed?.userId);
        this.currentUser = matched ? stripHash(matched) : null;
      } else {
        this.currentUser = null;
      }
    } catch {
      this.currentUser = null;
    }
  }

  private persistUsers(): void {
    this.storage.setItem(this.usersKey, JSON.stringify(this.users));
  }

  private persistSession(user: AuthUser | null): void {
    this.currentUser = user ? deepClone(user) : null;
    if (user) {
      this.storage.setItem(this.sessionKey, JSON.stringify({ userId: user.id }));
    } else {
      this.storage.removeItem(this.sessionKey);
    }
  }

  getCurrentUser(): AuthUser | null {
    return this.currentUser ? deepClone(this.currentUser) : null;
  }

  listUsers(): AuthUser[] {
    return this.users.map(stripHash);
  }

  async ensureDemoUser(demo: {
    name: string;
    email: string;
    password: string;
    role?: string;
  }): Promise<void> {
    const email = demo.email.trim().toLowerCase();
    if (!EMAIL_RE.test(email) || demo.password.length < 6) return;
    if (this.users.some((u) => u.email === email)) return;

    const { saltHex, hashHex } = await hashPassword(demo.password);
    this.users.push({
      id: `usr_demo_${Date.now().toString(36)}`,
      name: sanitizeText(demo.name.trim() || 'Demo User'),
      email,
      role: sanitizeText(demo.role || 'user'),
      createdAt: new Date().toISOString().slice(0, 10),
      saltHex,
      hashHex,
    });
    this.persistUsers();
  }

  async register(input: {
    name: string;
    email: string;
    password: string;
    role?: string;
  }): Promise<{ ok: boolean; user?: AuthUser; error?: string }> {
    const name = sanitizeText(input.name.trim());
    const email = input.email.trim().toLowerCase();
    const password = input.password;

    if (!name) return { ok: false, error: 'Full name is required.' };
    if (!EMAIL_RE.test(email)) return { ok: false, error: 'Please enter a valid email address.' };
    if (password.length < 6) return { ok: false, error: 'Password must be at least 6 characters.' };
    if (this.users.some((u) => u.email === email)) {
      return { ok: false, error: 'An account with this email already exists.' };
    }

    const { saltHex, hashHex } = await hashPassword(password);
    const rec: StoredAuthRecord = {
      id: `usr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      email,
      role: sanitizeText(input.role || 'user'),
      createdAt: new Date().toISOString().slice(0, 10),
      saltHex,
      hashHex,
    };
    this.users.push(rec);
    this.persistUsers();
    const publicUser = stripHash(rec);
    this.persistSession(publicUser);
    return { ok: true, user: publicUser };
  }

  async login(
    emailRaw: string,
    password: string,
  ): Promise<{ ok: boolean; user?: AuthUser; error?: string }> {
    const email = emailRaw.trim().toLowerCase();
    if (!EMAIL_RE.test(email) || !password) {
      return { ok: false, error: 'Email and password are required.' };
    }
    const found = this.users.find((u) => u.email === email);
    if (!found) {
      return { ok: false, error: 'Invalid email or password.' };
    }

    const candidate = await hashPassword(password, fromHex(found.saltHex));
    if (!constantTimeEqualHex(candidate.hashHex, found.hashHex)) {
      return { ok: false, error: 'Invalid email or password.' };
    }

    const publicUser = stripHash(found);
    this.persistSession(publicUser);
    return { ok: true, user: publicUser };
  }

  logout(): void {
    this.persistSession(null);
  }

  reset(): void {
    this.storage.removeItem(this.usersKey);
    this.storage.removeItem(this.sessionKey);
    this.users = [];
    this.currentUser = null;
  }
}
