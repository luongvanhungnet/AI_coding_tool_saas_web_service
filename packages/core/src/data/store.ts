import type { DataCollection, FieldDefinition } from '../schema/project.js';
import { deepClone, sanitizeCsvCell, sanitizeText } from '../security/validators.js';

export interface StorageAdapter {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export class MemoryStorageAdapter implements StorageAdapter {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

export class WebStorageAdapter implements StorageAdapter {
  private fallback = new MemoryStorageAdapter();
  getItem(key: string): string | null {
    try {
      if (typeof globalThis.localStorage !== 'undefined') {
        return globalThis.localStorage.getItem(key);
      }
    } catch {
      // ignore storage quota/privacy restrictions
    }
    return this.fallback.getItem(key);
  }
  setItem(key: string, value: string): void {
    try {
      if (typeof globalThis.localStorage !== 'undefined') {
        globalThis.localStorage.setItem(key, value);
        return;
      }
    } catch {
      // ignore
    }
    this.fallback.setItem(key, value);
  }
  removeItem(key: string): void {
    try {
      if (typeof globalThis.localStorage !== 'undefined') {
        globalThis.localStorage.removeItem(key);
        return;
      }
    } catch {
      // ignore
    }
    this.fallback.removeItem(key);
  }
}

export interface QueryOptions {
  search?: string;
  filters?: Array<{
    field: string;
    operator: 'eq' | 'neq' | 'contains' | 'gt' | 'gte' | 'lt' | 'lte';
    value: unknown;
  }>;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
}

export class DataEngine {
  private collections: DataCollection[];
  private data: Record<string, Array<Record<string, unknown>>> = {};
  private storage: StorageAdapter;
  private namespaceKey: string;

  constructor(options: {
    collections: DataCollection[];
    namespace: string;
    storage?: StorageAdapter;
  }) {
    this.collections = deepClone(options.collections);
    this.namespaceKey = `tf_data_${options.namespace}`;
    this.storage = options.storage ?? new MemoryStorageAdapter();
    this.load();
  }

  private load(): void {
    const raw = this.storage.getItem(this.namespaceKey);
    let persisted: Record<string, Array<Record<string, unknown>>> = {};
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          persisted = parsed as Record<string, Array<Record<string, unknown>>>;
        }
      } catch {
        persisted = {};
      }
    }

    for (const col of this.collections) {
      if (Array.isArray(persisted[col.id])) {
        this.data[col.id] = deepClone(persisted[col.id]);
      } else {
        this.data[col.id] = deepClone(col.seedData || []);
      }
    }
  }

  private persist(): void {
    this.storage.setItem(this.namespaceKey, JSON.stringify(this.data));
  }

  resetToSeed(): void {
    this.storage.removeItem(this.namespaceKey);
    this.data = {};
    for (const col of this.collections) {
      this.data[col.id] = deepClone(col.seedData || []);
    }
    this.persist();
  }

  syncSchema(collections: DataCollection[]): void {
    this.collections = deepClone(collections);
    for (const col of this.collections) {
      if (!Array.isArray(this.data[col.id])) {
        this.data[col.id] = deepClone(col.seedData || []);
      }
    }
    this.persist();
  }

  getCollections(): DataCollection[] {
    return this.collections;
  }

  getCollection(collectionId: string): DataCollection | undefined {
    return this.collections.find((c) => c.id === collectionId);
  }

  validateRecord(
    collectionId: string,
    record: Record<string, unknown>,
    isPartial = false,
  ): { valid: boolean; errors: string[]; normalized: Record<string, unknown> } {
    const col = this.getCollection(collectionId);
    if (!col) {
      return { valid: false, errors: [`Collection "${collectionId}" does not exist.`], normalized: {} };
    }

    const errors: string[] = [];
    const normalized: Record<string, unknown> = { ...record };

    for (const field of col.fields) {
      if (field.name === 'id') continue;
      let val = normalized[field.name];
      if ((val === undefined || val === null || val === '') && !isPartial && field.defaultValue !== undefined) {
        val = field.defaultValue;
        normalized[field.name] = val;
      }

      const empty = val === undefined || val === null || val === '';
      if (field.required && !isPartial && empty) {
        errors.push(`${field.label} is required.`);
        continue;
      }
      if (empty) continue;

      const coerced = coerceField(field, val);
      if (coerced.error) {
        errors.push(`${field.label}: ${coerced.error}`);
      } else {
        normalized[field.name] = coerced.value;
      }
    }

    return { valid: errors.length === 0, errors, normalized };
  }

  createRecord(
    collectionId: string,
    input: Record<string, unknown>,
  ): { ok: boolean; record?: Record<string, unknown>; error?: string } {
    const validation = this.validateRecord(collectionId, input, false);
    if (!validation.valid) {
      return { ok: false, error: validation.errors.join(' ') };
    }
    const list = this.data[collectionId] || [];
    const id =
      typeof validation.normalized.id === 'string' && validation.normalized.id
        ? validation.normalized.id
        : `rec_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const record: Record<string, unknown> = {
      ...validation.normalized,
      id,
      createdAt:
        validation.normalized.createdAt ?? new Date().toISOString().slice(0, 10),
    };
    list.unshift(record);
    this.data[collectionId] = list;
    this.persist();
    return { ok: true, record: deepClone(record) };
  }

  updateRecord(
    collectionId: string,
    id: string,
    patch: Record<string, unknown>,
  ): { ok: boolean; record?: Record<string, unknown>; error?: string } {
    const list = this.data[collectionId];
    if (!list) return { ok: false, error: `Collection "${collectionId}" does not exist.` };
    const idx = list.findIndex((r) => String(r.id) === String(id));
    if (idx === -1) return { ok: false, error: `Record "${id}" not found.` };

    const validation = this.validateRecord(collectionId, patch, true);
    if (!validation.valid) {
      return { ok: false, error: validation.errors.join(' ') };
    }
    const updated = { ...list[idx], ...validation.normalized, id: list[idx].id };
    list[idx] = updated;
    this.persist();
    return { ok: true, record: deepClone(updated) };
  }

  deleteRecord(collectionId: string, id: string): boolean {
    const list = this.data[collectionId];
    if (!list) return false;
    const before = list.length;
    this.data[collectionId] = list.filter((r) => String(r.id) !== String(id));
    if (this.data[collectionId].length !== before) {
      this.persist();
      return true;
    }
    return false;
  }

  listRecords(collectionId: string, query?: QueryOptions): Record<string, unknown>[] {
    let rows = deepClone(this.data[collectionId] || []);

    if (query?.filters && query.filters.length > 0) {
      rows = rows.filter((row) =>
        query.filters!.every((f) => {
          const val = row[f.field];
          switch (f.operator) {
            case 'eq':
              return String(val ?? '').toLowerCase() === String(f.value ?? '').toLowerCase();
            case 'neq':
              return String(val ?? '').toLowerCase() !== String(f.value ?? '').toLowerCase();
            case 'contains':
              return String(val ?? '').toLowerCase().includes(String(f.value ?? '').toLowerCase());
            case 'gt':
              return Number(val) > Number(f.value);
            case 'gte':
              return Number(val) >= Number(f.value);
            case 'lt':
              return Number(val) < Number(f.value);
            case 'lte':
              return Number(val) <= Number(f.value);
            default:
              return true;
          }
        }),
      );
    }

    if (query?.search && query.search.trim()) {
      const q = query.search.trim().toLowerCase();
      rows = rows.filter((row) =>
        Object.values(row).some((v) => String(v ?? '').toLowerCase().includes(q)),
      );
    }

    if (query?.sortBy) {
      const field = query.sortBy;
      const dir = query.sortDir === 'desc' ? -1 : 1;
      rows.sort((a, b) => {
        const av = a[field];
        const bv = b[field];
        if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
        return String(av ?? '').localeCompare(String(bv ?? '')) * dir;
      });
    }

    if (query?.page !== undefined && query?.pageSize !== undefined && query.pageSize > 0) {
      const start = Math.max(0, (query.page - 1) * query.pageSize);
      rows = rows.slice(start, start + query.pageSize);
    }

    return rows;
  }

  resolveRelationLabel(collectionId: string, recordId: string, displayField = 'name'): string {
    const target = (this.data[collectionId] || []).find((r) => String(r.id) === String(recordId));
    if (!target) return recordId;
    return String(target[displayField] ?? target.title ?? target.name ?? recordId);
  }

  aggregate(
    collectionId: string,
    field: string,
    op: 'sum' | 'avg' | 'count' | 'min' | 'max',
  ): number {
    const rows = this.data[collectionId] || [];
    if (op === 'count') return rows.length;
    if (rows.length === 0) return 0;

    const nums = rows
      .map((r) => Number(r[field]))
      .filter((n) => !Number.isNaN(n) && Number.isFinite(n));
    if (nums.length === 0) return 0;

    switch (op) {
      case 'sum':
        return nums.reduce((acc, n) => acc + n, 0);
      case 'avg':
        return nums.reduce((acc, n) => acc + n, 0) / nums.length;
      case 'min':
        return Math.min(...nums);
      case 'max':
        return Math.max(...nums);
    }
  }

  groupAggregate(
    collectionId: string,
    groupField: string,
    valueField: string,
    op: 'sum' | 'count' = 'sum',
  ): Array<{ label: string; value: number }> {
    const rows = this.data[collectionId] || [];
    const grouped = new Map<string, number>();

    for (const row of rows) {
      const key = String(row[groupField] ?? 'Other') || 'Other';
      const prev = grouped.get(key) ?? 0;
      if (op === 'count') {
        grouped.set(key, prev + 1);
      } else {
        const num = Number(row[valueField] ?? 0);
        grouped.set(key, prev + (Number.isFinite(num) ? num : 0));
      }
    }

    return Array.from(grouped.entries()).map(([label, value]) => ({ label, value }));
  }

  exportCsv(collectionId: string): string {
    const col = this.getCollection(collectionId);
    const rows = this.data[collectionId] || [];
    const headers = col
      ? col.fields.map((f) => f.name)
      : Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
    if (headers.length === 0) return '';

    const lines = [headers.map((h) => sanitizeCsvCell(h)).join(',')];
    for (const row of rows) {
      lines.push(headers.map((h) => sanitizeCsvCell(row[h])).join(','));
    }
    return lines.join('\n');
  }

  importCsv(collectionId: string, csvText: string): { imported: number; errors: string[] } {
    const parsedRows = parseCsvText(csvText);
    if (parsedRows.length < 2) {
      return { imported: 0, errors: ['CSV must contain a header row and at least one data row.'] };
    }
    const headers = parsedRows[0].map((h) => h.trim());
    let imported = 0;
    const errors: string[] = [];

    for (let i = 1; i < parsedRows.length; i += 1) {
      const cells = parsedRows[i];
      if (cells.length === 1 && cells[0].trim() === '') continue;
      const obj: Record<string, unknown> = {};
      headers.forEach((h, idx) => {
        if (h) obj[h] = cells[idx] ?? '';
      });
      const res = this.createRecord(collectionId, obj);
      if (res.ok) {
        imported += 1;
      } else if (res.error) {
        errors.push(`Row ${i + 1}: ${res.error}`);
      }
    }

    return { imported, errors };
  }

  exportBackupJson(): string {
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        data: this.data,
      },
      null,
      2,
    );
  }

  restoreBackupJson(jsonText: string): { ok: boolean; error?: string } {
    try {
      const parsed = JSON.parse(jsonText) as { data?: Record<string, unknown> };
      if (!parsed || typeof parsed !== 'object' || !parsed.data || typeof parsed.data !== 'object') {
        return { ok: false, error: 'Invalid backup format: missing "data" object.' };
      }
      for (const col of this.collections) {
        if (Array.isArray(parsed.data[col.id])) {
          this.data[col.id] = deepClone(parsed.data[col.id] as Array<Record<string, unknown>>);
        }
      }
      this.persist();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Invalid JSON backup.' };
    }
  }
}

function coerceField(
  field: FieldDefinition,
  raw: unknown,
): { value?: unknown; error?: string } {
  switch (field.type) {
    case 'number': {
      const num = typeof raw === 'number' ? raw : Number(raw);
      if (Number.isNaN(num) || !Number.isFinite(num)) {
        return { error: 'Must be a valid number.' };
      }
      if (field.min !== undefined && num < field.min) {
        return { error: `Must be >= ${field.min}.` };
      }
      if (field.max !== undefined && num > field.max) {
        return { error: `Must be <= ${field.max}.` };
      }
      return { value: num };
    }
    case 'boolean': {
      if (typeof raw === 'boolean') return { value: raw };
      if (raw === 'true' || raw === '1' || raw === 1) return { value: true };
      if (raw === 'false' || raw === '0' || raw === 0) return { value: false };
      return { error: 'Must be a boolean.' };
    }
    case 'select': {
      const str = sanitizeText(String(raw));
      if (field.options && field.options.length > 0 && !field.options.includes(str)) {
        return { error: `Must be one of: ${field.options.join(', ')}.` };
      }
      return { value: str };
    }
    case 'date':
    case 'relation':
    case 'string':
    default: {
      const str = sanitizeText(String(raw));
      if (field.minLength !== undefined && str.length < field.minLength) {
        return { error: `Must be at least ${field.minLength} characters.` };
      }
      if (field.maxLength !== undefined && str.length > field.maxLength) {
        return { error: `Must be at most ${field.maxLength} characters.` };
      }
      return { value: str };
    }
  }
}

export function parseCsvText(input: string, options: { strict?: boolean } = {}): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  let quoteClosed = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
          quoteClosed = true;
        }
      } else {
        cell += ch;
      }
    } else if (options.strict && quoteClosed && ch !== ',' && ch !== '\r' && ch !== '\n') {
      throw new Error('Unexpected character after a closing CSV quote.');
    } else if (ch === '"') {
      if (options.strict && cell) throw new Error('Unexpected quote inside an unquoted CSV field.');
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
      quoteClosed = false;
    } else if (ch === '\r') {
      if (input[i + 1] === '\n') i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      quoteClosed = false;
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      quoteClosed = false;
    } else {
      cell += ch;
    }
  }
  if (options.strict && inQuotes) throw new Error('Unclosed CSV quote.');
  if (cell.length > 0 || row.length > 0 || (options.strict && quoteClosed)) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}
