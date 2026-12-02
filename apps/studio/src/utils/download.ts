export const DEFAULT_EXPORT_FILENAME = 'templateforge-export';

const MAX_EXPORT_BASENAME_LENGTH = 96;
const MAX_EXPORT_EXT_LENGTH = 24;

// Windows reserved device names (case-insensitive, with or without extension)
const WINDOWS_RESERVED_FILENAME_RE = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;
// ASCII C0/C1/DEL control chars plus Unicode bidi overrides and invisible formatting chars
const UNSAFE_CONTROL_AND_BIDI_RE = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
// Combining diacritical marks left after NFKD decomposition
const COMBINING_DIACRITICS_RE = /[\u0300-\u036f]/g;
// Common Latin characters that do not decompose into base ASCII letters under NFKD
const EXTRA_LATIN_MAP: Record<string, string> = {
  đ: 'd',
  Đ: 'd',
  ł: 'l',
  Ł: 'l',
  ø: 'o',
  Ø: 'o',
  ß: 'ss',
  æ: 'ae',
  Æ: 'ae',
  œ: 'oe',
  Œ: 'oe',
};

function sanitizeExtension(ext?: string): string {
  if (typeof ext !== 'string') return '';
  const cleaned = ext
    .normalize('NFKD')
    .replace(UNSAFE_CONTROL_AND_BIDI_RE, '')
    .toLowerCase();

  const segments = cleaned
    .split(/[.\/\\]+/)
    .map((segment) => segment.replace(/[^a-z0-9]/g, ''))
    .filter(Boolean);

  if (segments.length === 0) return '';
  return segments.join('.').slice(0, MAX_EXPORT_EXT_LENGTH).replace(/\.+$/, '');
}

export function sanitizeExportFilename(name: string, ext?: string): string {
  let safeExt = sanitizeExtension(ext);
  let raw = typeof name === 'string' ? name : '';

  raw = raw
    .replace(/[đĐłŁøØßæÆœŒ]/g, (ch) => EXTRA_LATIN_MAP[ch] ?? ch)
    .normalize('NFKD')
    .replace(COMBINING_DIACRITICS_RE, '')
    .replace(UNSAFE_CONTROL_AND_BIDI_RE, '');

  let base = raw
    .toLowerCase()
    .replace(/\.{2,}/g, '-')
    .replace(/[/\\]+/g, '-')
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/(?<![a-z0-9])\.|\.(?![a-z0-9])/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[._-]+|[._-]+$/g, '');

  if (safeExt && base.endsWith(`.${safeExt}`)) {
    base = base.slice(0, -(safeExt.length + 1)).replace(/^[._-]+|[._-]+$/g, '');
  }

  if (ext === undefined && base.length > MAX_EXPORT_BASENAME_LENGTH) {
    const extensionStart = base.indexOf('.', base.length - MAX_EXPORT_EXT_LENGTH - 1);
    if (extensionStart >= 0) {
      safeExt = sanitizeExtension(base.slice(extensionStart + 1));
      base = base.slice(0, extensionStart);
    }
  }

  if (base.length > MAX_EXPORT_BASENAME_LENGTH) {
    base = base.slice(0, MAX_EXPORT_BASENAME_LENGTH).replace(/^[._-]+|[._-]+$/g, '');
  }

  if (!base) {
    base = DEFAULT_EXPORT_FILENAME;
  }

  const firstSegment = base.split('.')[0] ?? '';
  if (WINDOWS_RESERVED_FILENAME_RE.test(firstSegment)) {
    const prefix = `${DEFAULT_EXPORT_FILENAME}-`;
    const tail = base
      .slice(0, Math.max(1, MAX_EXPORT_BASENAME_LENGTH - prefix.length))
      .replace(/[._-]+$/g, '');
    base = `${prefix}${tail}`;
  }

  return safeExt ? `${base}.${safeExt}` : base;
}

export function downloadBytes(filename: string, bytes: Uint8Array, mime = 'application/zip'): void {
  const safeFilename = sanitizeExportFilename(filename);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeFilename;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const safeFilename = sanitizeExportFilename(filename);
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeFilename;
  a.click();
  URL.revokeObjectURL(url);
}
