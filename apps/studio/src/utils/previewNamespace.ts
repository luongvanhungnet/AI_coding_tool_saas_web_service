import type { Project } from '@templateforge/core';

export const PREVIEW_NAMESPACE_PREFIX = 'tf_preview_';
export const DESIGN_NAMESPACE_PREFIX = 'studio_design_';
export const DEFAULT_PROJECT_ID = 'default-project';

const MAX_PROJECT_ID_LENGTH = 64;
const MAX_SANITIZED_BASE_LENGTH = 48;

// Canonical IDs are alphanumeric-bounded and free of separators/control chars.
const CANONICAL_PROJECT_ID_RE = /^[A-Za-z0-9](?:[A-Za-z0-9_-]{0,62}[A-Za-z0-9])?$/;

// Reserved storage prefixes that must never be spoofed via a project ID.
const RESERVED_PREFIX_RE = /^(?:tf_preview_|tf_data_|tf_cart_|tf_auth_|tf_studio_|studio_design_)+/i;

// Exact structural patterns for keys created by previewNamespace + DataEngine/CommerceEngine/LocalAuthEngine.
const PREVIEW_KEY_OWNER_PATTERNS: ReadonlyArray<RegExp> = [
  /^tf_preview_([A-Za-z0-9](?:[A-Za-z0-9_-]*[A-Za-z0-9])?)_[0-9a-z]+$/,
  /^tf_data_tf_preview_([A-Za-z0-9](?:[A-Za-z0-9_-]*[A-Za-z0-9])?)_[0-9a-z]+$/,
  /^tf_cart_tf_preview_([A-Za-z0-9](?:[A-Za-z0-9_-]*[A-Za-z0-9])?)_[0-9a-z]+$/,
  /^tf_auth_tf_preview_([A-Za-z0-9](?:[A-Za-z0-9_-]*[A-Za-z0-9])?)_[0-9a-z]+_(?:users|session|revoked)$/,
];

export interface PreviewStorageLike {
  getItem: (key: string) => string | null;
  setItem?: (key: string, value: string) => void;
  removeItem: (key: string) => void;
  length?: number;
  key?: (index: number) => string | null;
  keys?: () => Iterable<string>;
}

export interface ResetPreviewStoreOptions {
  /** Storage backend to clear. Defaults to globalThis.localStorage when available. */
  storage?: PreviewStorageLike | null;
  /**
   * When true (default), also clears stale seed-revision preview keys owned by the
   * exact same sanitized projectId without ever matching sibling or prefix-sharing projects.
   */
  includeStaleRevisions?: boolean;
}

export interface ResetPreviewStoreResult {
  namespace: string;
  projectId: string;
  removedKeys: string[];
}

function fnv1a32(input: string): string {
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash = Math.imul(hash ^ input.charCodeAt(index), 16777619);
  }
  return (hash >>> 0).toString(36);
}

function isEmptyProjectId(rawId: unknown): boolean {
  return typeof rawId !== 'string' || rawId.trim().length === 0;
}

function isCanonicalProjectId(rawId: string): boolean {
  if (rawId.length === 0 || rawId.length > MAX_PROJECT_ID_LENGTH) return false;
  if (!CANONICAL_PROJECT_ID_RE.test(rawId)) return false;
  if (RESERVED_PREFIX_RE.test(rawId)) return false;
  return true;
}

/**
 * Normalizes a raw project ID into a safe, bounded, collision-resistant storage segment.
 * Valid canonical IDs are preserved verbatim for backward compatibility with `tf_preview_<projectId>`.
 * Empty, invalid, path-traversal, or prefix-spoofing IDs are normalized deterministically with
 * a hash disambiguator so distinct raw IDs never collide with valid projects or each other.
 */
export function sanitizeProjectId(rawId: unknown): string {
  if (isEmptyProjectId(rawId)) {
    return DEFAULT_PROJECT_ID;
  }

  const raw = rawId as string;
  if (isCanonicalProjectId(raw)) {
    return raw;
  }

  const stripped = raw.replace(RESERVED_PREFIX_RE, '');
  let base = stripped
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[_-]+|[_-]+$/g, '');

  if (base.length > MAX_SANITIZED_BASE_LENGTH) {
    base = base.slice(0, MAX_SANITIZED_BASE_LENGTH).replace(/[_-]+$/g, '');
  }

  if (!base || RESERVED_PREFIX_RE.test(base)) {
    base = 'project';
  }

  return `${base}_${fnv1a32(raw)}`;
}

// Preview and Store Management use the same sandbox for each revision of the sample data.
export function previewNamespace(project: Pick<Project, 'id' | 'collections'>): string {
  const safeId = sanitizeProjectId(project?.id);
  const collections = Array.isArray(project?.collections) ? project.collections : [];
  const source = JSON.stringify(
    collections.map((collection) => [collection.id, collection.seedData ?? []]),
  );
  const seedDigest = isEmptyProjectId(project?.id)
    ? fnv1a32(`\x00empty\x00${source}`)
    : fnv1a32(source);
  return `${PREVIEW_NAMESPACE_PREFIX}${safeId}_${seedDigest}`;
}

/**
 * Returns the sanitized design-mode storage namespace for a project.
 */
export function designNamespace(projectOrId: string | Pick<Project, 'id'>): string {
  const rawId = typeof projectOrId === 'string' ? projectOrId : projectOrId?.id;
  return `${DESIGN_NAMESPACE_PREFIX}${sanitizeProjectId(rawId)}`;
}

/**
 * Lists all exact localStorage keys created for a single preview namespace.
 */
export function getPreviewStoreKeys(namespace: string): string[] {
  return [
    namespace,
    `tf_data_${namespace}`,
    `tf_cart_${namespace}`,
    `tf_auth_${namespace}_users`,
    `tf_auth_${namespace}_session`,
    `tf_auth_${namespace}_revoked`,
  ];
}

function extractPreviewKeyOwnerProjectId(key: string): string | null {
  for (const pattern of PREVIEW_KEY_OWNER_PATTERNS) {
    const match = pattern.exec(key);
    if (match?.[1]) {
      return match[1];
    }
  }
  return null;
}

/**
 * Checks whether a storage key belongs exclusively to the given project's preview sandbox.
 * Guarded against prefix collisions (e.g., `shop` never matches `shop_b`, `shop2`, or `shop_<hash>`).
 */
export function isKeyOwnedByPreviewProject(
  key: string,
  project: Pick<Project, 'id' | 'collections'>,
  options: { includeStaleRevisions?: boolean } = {},
): boolean {
  const targetNamespace = previewNamespace(project);
  if (getPreviewStoreKeys(targetNamespace).includes(key)) {
    return true;
  }

  if (options.includeStaleRevisions === false) {
    return false;
  }

  // Empty/invalid fallback IDs only reset their exact namespace keys, never broader stale sweeps.
  if (isEmptyProjectId(project?.id)) {
    return false;
  }

  const ownerProjectId = extractPreviewKeyOwnerProjectId(key);
  if (!ownerProjectId) {
    return false;
  }

  return ownerProjectId === sanitizeProjectId(project.id);
}

function resolveStorage(explicit?: PreviewStorageLike | null): PreviewStorageLike | null {
  if (explicit !== undefined) {
    return explicit;
  }
  try {
    if (typeof globalThis.localStorage !== 'undefined') {
      return globalThis.localStorage;
    }
  } catch {
    // ignore storage access errors in restricted/private environments
  }
  return null;
}

function snapshotStorageKeys(storage: PreviewStorageLike): string[] {
  try {
    if (typeof storage.keys === 'function') {
      return Array.from(storage.keys());
    }
    if (typeof storage.length === 'number' && typeof storage.key === 'function') {
      const keys: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (typeof key === 'string') {
          keys.push(key);
        }
      }
      return keys;
    }
  } catch {
    // ignore storage enumeration failures
  }
  return [];
}

/**
 * Resets preview sandbox storage strictly scoped to a single project.
 * Never modifies keys belonging to other projects, design-mode storage, or Studio metadata.
 */
export function resetPreviewStore(
  project: Pick<Project, 'id' | 'collections'>,
  options: ResetPreviewStoreOptions = {},
): ResetPreviewStoreResult {
  const namespace = previewNamespace(project);
  const projectId = sanitizeProjectId(project?.id);
  const storage = resolveStorage(options.storage);
  const removedKeys: string[] = [];

  if (!storage) {
    return { namespace, projectId, removedKeys };
  }

  const includeStaleRevisions = options.includeStaleRevisions ?? true;
  const candidateKeys = new Set<string>(getPreviewStoreKeys(namespace));

  for (const existingKey of snapshotStorageKeys(storage)) {
    if (isKeyOwnedByPreviewProject(existingKey, project, { includeStaleRevisions })) {
      candidateKeys.add(existingKey);
    }
  }

  for (const key of candidateKeys) {
    try {
      const existed = storage.getItem(key) !== null;
      storage.removeItem(key);
      if (existed) {
        removedKeys.push(key);
      }
    } catch {
      // ignore storage errors on individual keys
    }
  }

  return { namespace, projectId, removedKeys };
}
