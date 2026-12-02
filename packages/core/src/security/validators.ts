export const FORBIDDEN_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export const SECRET_FIELD_KEYS = new Set([
  'apiKey',
  'deepseekApiKey',
  'keystorePassword',
  'keyPassword',
  'privateKey',
  'secretKey',
  'signingPassword',
  'authToken',
]);

export const APPROVED_TEMPLATE_DEPENDENCIES = new Set([
  'react',
  'react-dom',
  'lucide-react',
  '@capacitor/core',
  '@capacitor/android',
  '@capacitor/camera',
  '@capacitor/filesystem',
  '@capacitor/share',
]);

export const DEFAULT_SAFE_OBJECT_MAX_DEPTH = 64;

export interface AssertSafeObjectOptions {
  maxDepth?: number;
}

const URL_CONTROL_CHAR_RE = /[\u0000-\u001F\u007F-\u009F]/;
const URL_UNSAFE_RAW_CHAR_RE = /[\s<>"'`\\]/;
const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const SAFE_HTTP_PREFIX_RE = /^https?:\/\/[^/?#\s]/i;
const SAFE_REL_ASSET_RE = /^(\.?\/)?assets\/[a-zA-Z0-9_.-]+$/;
const SAFE_EMAIL_RE = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/;
const SAFE_TEL_URL_RE = /^tel:\+?[0-9().\s-]{1,32}$/i;
const SAFE_IDENTIFIER_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/;
const ANDROID_PACKAGE_ID_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
const PLAIN_NUMERIC_CSV_RE = /^-?\d+(?:\.\d+)?$/;
const CSV_FORMULA_TRIGGER_RE = /^[\s\u0000-\u001F\u007F\u200B-\u200D\uFEFF]*[=+\-@\t\r]/;

function normalizeSafeObjectMaxDepth(maxDepth?: number): number {
  if (maxDepth === undefined) return DEFAULT_SAFE_OBJECT_MAX_DEPTH;
  if (!Number.isFinite(maxDepth) || maxDepth < 0) return 0;
  return Math.floor(maxDepth);
}

export function assertSafeObject(
  value: unknown,
  path = 'root',
  options?: AssertSafeObjectOptions,
): void {
  const maxDepth = normalizeSafeObjectMaxDepth(options?.maxDepth);
  const ancestors = new Set<object>();
  const validatedHeight = new WeakMap<object, number>();

  const walk = (node: unknown, currentPath: string, depth: number): number => {
    if (node === null || typeof node !== 'object') return 0;
    if (depth > maxDepth) {
      throw new Error(`Maximum object nesting depth (${maxDepth}) exceeded at ${currentPath}`);
    }
    if (ancestors.has(node)) {
      throw new Error(`Circular reference detected at ${currentPath}`);
    }
    const cachedHeight = validatedHeight.get(node);
    if (cachedHeight !== undefined) {
      if (depth + cachedHeight > maxDepth) {
        throw new Error(`Maximum object nesting depth (${maxDepth}) exceeded at ${currentPath}`);
      }
      return cachedHeight;
    }

    ancestors.add(node);
    let maxChildHeight = 0;

    try {
      const ownNames = Object.getOwnPropertyNames(node);
      for (const key of ownNames) {
        if (FORBIDDEN_OBJECT_KEYS.has(key)) {
          throw new Error(`Forbidden prototype key "${key}" detected at ${currentPath}`);
        }
      }

      if (Array.isArray(node)) {
        for (let i = 0; i < node.length; i += 1) {
          const child = node[i];
          if (child !== null && typeof child === 'object') {
            const childHeight = walk(child, `${currentPath}[${i}]`, depth + 1);
            if (childHeight + 1 > maxChildHeight) maxChildHeight = childHeight + 1;
          }
        }
        const record = node as unknown as Record<string, unknown>;
        for (const key of ownNames) {
          if (key === 'length') continue;
          const idx = Number(key);
          if (Number.isInteger(idx) && idx >= 0 && idx < node.length && String(idx) === key) {
            continue;
          }
          const child = record[key];
          if (child !== null && typeof child === 'object') {
            const childHeight = walk(child, `${currentPath}.${key}`, depth + 1);
            if (childHeight + 1 > maxChildHeight) maxChildHeight = childHeight + 1;
          }
        }
      } else if (node instanceof Map) {
        let entryIndex = 0;
        for (const [k, v] of node.entries()) {
          if (typeof k === 'string' && FORBIDDEN_OBJECT_KEYS.has(k)) {
            throw new Error(`Forbidden prototype key "${k}" detected at ${currentPath}`);
          }
          if (k !== null && typeof k === 'object') {
            const childHeight = walk(k, `${currentPath}<key:${entryIndex}>`, depth + 1);
            if (childHeight + 1 > maxChildHeight) maxChildHeight = childHeight + 1;
          }
          if (v !== null && typeof v === 'object') {
            const childHeight = walk(v, `${currentPath}<val:${entryIndex}>`, depth + 1);
            if (childHeight + 1 > maxChildHeight) maxChildHeight = childHeight + 1;
          }
          entryIndex += 1;
        }
        const record = node as unknown as Record<string, unknown>;
        for (const key of ownNames) {
          const child = record[key];
          if (child !== null && typeof child === 'object') {
            const childHeight = walk(child, `${currentPath}.${key}`, depth + 1);
            if (childHeight + 1 > maxChildHeight) maxChildHeight = childHeight + 1;
          }
        }
      } else if (node instanceof Set) {
        let entryIndex = 0;
        for (const item of node.values()) {
          if (item !== null && typeof item === 'object') {
            const childHeight = walk(item, `${currentPath}<item:${entryIndex}>`, depth + 1);
            if (childHeight + 1 > maxChildHeight) maxChildHeight = childHeight + 1;
          }
          entryIndex += 1;
        }
        const record = node as unknown as Record<string, unknown>;
        for (const key of ownNames) {
          const child = record[key];
          if (child !== null && typeof child === 'object') {
            const childHeight = walk(child, `${currentPath}.${key}`, depth + 1);
            if (childHeight + 1 > maxChildHeight) maxChildHeight = childHeight + 1;
          }
        }
      } else {
        const obj = node as Record<string, unknown>;
        for (const key of ownNames) {
          const child = obj[key];
          if (child !== null && typeof child === 'object') {
            const childHeight = walk(child, `${currentPath}.${key}`, depth + 1);
            if (childHeight + 1 > maxChildHeight) maxChildHeight = childHeight + 1;
          }
        }
      }
    } finally {
      ancestors.delete(node);
    }

    validatedHeight.set(node, maxChildHeight);
    return maxChildHeight;
  };

  walk(value, path, 0);
}

export function stripSecrets<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => stripSecrets(item)) as unknown as T;
  }
  const src = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(src)) {
    if (FORBIDDEN_OBJECT_KEYS.has(key) || SECRET_FIELD_KEYS.has(key)) {
      continue;
    }
    out[key] = stripSecrets(src[key]);
  }
  return out as T;
}

export function sanitizeText(input: string): string {
  // Remove ASCII control characters except tab, newline, carriage return
  return String(input).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');
}

export function isSafeUrl(url: string): boolean {
  if (typeof url !== 'string') return false;
  if (URL_CONTROL_CHAR_RE.test(url)) return false;

  const trimmed = url.trim();
  if (!trimmed) return true;

  // Fragment-only internal anchor links
  if (trimmed.startsWith('#')) {
    return !URL_UNSAFE_RAW_CHAR_RE.test(trimmed);
  }

  // Safe inline raster image data URLs (explicitly excluding SVG and HTML)
  if (/^data:/i.test(trimmed)) {
    return SAFE_DATA_IMAGE_RE.test(trimmed);
  }

  // Safe tel: links (must contain at least one digit and no unsafe characters)
  if (/^tel:/i.test(trimmed)) {
    const body = trimmed.slice(4);
    return SAFE_TEL_URL_RE.test(trimmed) && /\d/.test(body);
  }

  // Reject whitespace, HTML breakout chars, and backslashes in all remaining URL forms
  if (URL_UNSAFE_RAW_CHAR_RE.test(trimmed)) {
    return false;
  }

  // Safe mailto: links with validated recipient address(es)
  if (/^mailto:/i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'mailto:') return false;
    } catch {
      return false;
    }
    const rest = trimmed.slice(7);
    const [rawAddresses] = rest.split('?', 1);
    if (!rawAddresses) return false;
    const recipients = rawAddresses.split(',');
    return recipients.every((addr) => SAFE_EMAIL_RE.test(addr));
  }

  // Safe http: / https: URLs validated via WHATWG URL parser
  if (/^https?:/i.test(trimmed)) {
    if (!SAFE_HTTP_PREFIX_RE.test(trimmed)) return false;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
      if (!parsed.hostname || parsed.hostname.startsWith('.') || parsed.hostname.includes('..')) {
        return false;
      }
      return true;
    } catch {
      return false;
    }
  }

  // Safe relative root paths starting with single '/' (reject protocol-relative '//...')
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//')) return false;
    const pathPart = trimmed.split(/[?#]/, 1)[0];
    for (const segment of pathPart.split('/')) {
      if (segment === '..') return false;
      try {
        if (decodeURIComponent(segment) === '..') return false;
      } catch {
        return false;
      }
    }
    try {
      const parsed = new URL(trimmed, 'https://example.invalid');
      return parsed.origin === 'https://example.invalid';
    } catch {
      return false;
    }
  }

  // Safe relative assets/ paths (excluding '.' / '..' traversal names)
  if (SAFE_REL_ASSET_RE.test(trimmed)) {
    const fileName = trimmed.slice(trimmed.lastIndexOf('/') + 1);
    return fileName !== '.' && fileName !== '..';
  }

  return false;
}

export function isSafeIdentifier(id: string): boolean {
  return SAFE_IDENTIFIER_RE.test(id);
}

export function isValidAndroidPackageId(packageId: string): boolean {
  return ANDROID_PACKAGE_ID_RE.test(packageId) && packageId.length <= 120;
}

export function isSafeRelativePath(relPath: string): boolean {
  if (!relPath || relPath.includes('\0')) return false;
  if (relPath.startsWith('/') || relPath.startsWith('\\')) return false;
  if (/^[a-zA-Z]:/.test(relPath)) return false;
  const normalized = relPath.replace(/\\/g, '/');
  const segments = normalized.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') return false;
  }
  return true;
}

export function isSafeColor(color: string): boolean {
  const trimmed = color.trim();
  if (!trimmed) return false;
  if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) return true;
  if (/^(rgb|rgba|hsl|hsla)\([0-9.,%\s+-]+\)$/.test(trimmed)) return true;
  if (/^[a-zA-Z]{2,24}$/.test(trimmed)) return true;
  return false;
}

export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  const str = String(value);
  // Protect spreadsheets against formula injection (including leading whitespace/control chars)
  // while leaving plain finite decimal numbers intact.
  const isPlainNumeric = PLAIN_NUMERIC_CSV_RE.test(str);
  const needsFormulaGuard = !isPlainNumeric && CSV_FORMULA_TRIGGER_RE.test(str);
  const safe = needsFormulaGuard ? `'${str}` : str;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function validateDependencies(deps: string[]): { valid: boolean; disallowed: string[] } {
  const disallowed = deps.filter((d) => !APPROVED_TEMPLATE_DEPENDENCIES.has(d));
  return { valid: disallowed.length === 0, disallowed };
}

export function slugify(input: string): string {
  const base = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || 'item';
}

export function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
