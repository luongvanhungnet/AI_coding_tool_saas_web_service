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

const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i;
const SAFE_HTTP_URL_RE = /^https?:\/\/[^\s<>"'`]+$/i;
const SAFE_REL_ASSET_RE = /^(\.?\/)?assets\/[a-zA-Z0-9_.-]+$/;
const SAFE_IDENTIFIER_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/;
const ANDROID_PACKAGE_ID_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;

export function assertSafeObject(value: unknown, path = 'root'): void {
  if (value === null || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      assertSafeObject(value[i], `${path}[${i}]`);
    }
    return;
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.getOwnPropertyNames(obj)) {
    if (FORBIDDEN_OBJECT_KEYS.has(key)) {
      throw new Error(`Forbidden prototype key "${key}" detected at ${path}`);
    }
    assertSafeObject(obj[key], `${path}.${key}`);
  }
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
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('#')) return true;
  if (SAFE_DATA_IMAGE_RE.test(trimmed)) return true;
  if (SAFE_HTTP_URL_RE.test(trimmed)) return true;
  if (SAFE_REL_ASSET_RE.test(trimmed)) return true;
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
  const str = String(value);
  // Protect spreadsheets against formula injection while leaving finite numbers intact
  const isNumeric = str !== '' && !Number.isNaN(Number(str)) && Number.isFinite(Number(str));
  const needsFormulaGuard = !isNumeric && /^[=+\-@\t\r]/.test(str);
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
