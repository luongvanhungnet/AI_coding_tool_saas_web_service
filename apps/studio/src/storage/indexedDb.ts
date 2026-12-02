import { openDB, type IDBPDatabase } from 'idb';
import {
  migrateProject,
  stripSecrets,
  UnsupportedSchemaVersionError,
  type Project,
  type ProjectSnapshot,
} from '@templateforge/core';

export const DB_NAME = 'templateforge_studio_db';
export const DB_VERSION = 2;
export const STORE_PROJECTS = 'projects';
export const STORE_SNAPSHOTS = 'snapshots';
export const LAST_PROJECT_KEY = 'tf_studio_last_project_id';

export type StorageErrorCode =
  | 'QUOTA_EXCEEDED'
  | 'CORRUPTED_RECORD'
  | 'UNSUPPORTED_SCHEMA_VERSION'
  | 'DB_OPEN_FAILED'
  | 'STORAGE_UNAVAILABLE'
  | 'STORAGE_OPERATION_FAILED';

export type StorageStoreName = 'projects' | 'snapshots' | 'database';

export interface StorageRecoveryIssue {
  code: StorageErrorCode;
  store: StorageStoreName;
  recordId?: string;
  message: string;
  recoverable: boolean;
  remediation: string;
}

export class StudioStorageError extends Error {
  readonly code: StorageErrorCode;
  readonly store: StorageStoreName;
  readonly recordId?: string;
  readonly recoverable: boolean;
  readonly remediation: string;
  readonly cause?: unknown;

  constructor(issue: StorageRecoveryIssue, cause?: unknown) {
    super(issue.message);
    this.name = 'StudioStorageError';
    this.code = issue.code;
    this.store = issue.store;
    this.recordId = issue.recordId;
    this.recoverable = issue.recoverable;
    this.remediation = issue.remediation;
    this.cause = cause;
  }

  toIssue(): StorageRecoveryIssue {
    return {
      code: this.code,
      store: this.store,
      ...(this.recordId !== undefined ? { recordId: this.recordId } : {}),
      message: this.message,
      recoverable: this.recoverable,
      remediation: this.remediation,
    };
  }
}

export interface StorageReadResult<T> {
  ok: boolean;
  data: T;
  warnings: string[];
  issues: StorageRecoveryIssue[];
  error?: StorageRecoveryIssue;
}

export interface StorageWriteResult {
  ok: boolean;
  error?: StorageRecoveryIssue;
  recoveredFromQuota?: boolean;
  prunedSnapshots?: number;
}

export interface UpgradeableObjectStore {
  indexNames: { contains(name: string): boolean };
  createIndex(name: string, keyPath: string, options?: { unique?: boolean }): unknown;
}

export interface UpgradeableDb {
  objectStoreNames: { contains(name: string): boolean };
  createObjectStore(name: string, options: { keyPath: string }): UpgradeableObjectStore;
}

export interface UpgradeableTransaction {
  objectStore(name: string): UpgradeableObjectStore;
}

export function upgradeStudioDb(
  db: UpgradeableDb,
  oldVersion: number,
  transaction?: UpgradeableTransaction,
): void {
  // v0 -> v1: create initial projects & snapshots object stores
  if (oldVersion < 1) {
    if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
      db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
    }
    if (!db.objectStoreNames.contains(STORE_SNAPSHOTS)) {
      const snapStore = db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'id' });
      snapStore.createIndex('projectId', 'projectId', { unique: false });
    }
  }

  // v1 -> v2: add updatedAt & createdAt indexes without touching existing records
  if (oldVersion < 2) {
    const projectStore = db.objectStoreNames.contains(STORE_PROJECTS)
      ? transaction?.objectStore(STORE_PROJECTS)
      : db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
    if (projectStore && !projectStore.indexNames.contains('updatedAt')) {
      projectStore.createIndex('updatedAt', 'updatedAt', { unique: false });
    }

    const snapStore = db.objectStoreNames.contains(STORE_SNAPSHOTS)
      ? transaction?.objectStore(STORE_SNAPSHOTS)
      : db.createObjectStore(STORE_SNAPSHOTS, { keyPath: 'id' });
    if (snapStore) {
      if (!snapStore.indexNames.contains('projectId')) {
        snapStore.createIndex('projectId', 'projectId', { unique: false });
      }
      if (!snapStore.indexNames.contains('createdAt')) {
        snapStore.createIndex('createdAt', 'createdAt', { unique: false });
      }
    }
  }
}

export function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as {
    name?: unknown;
    code?: unknown;
    message?: unknown;
    cause?: unknown;
  };
  if (
    candidate.name === 'QuotaExceededError' ||
    candidate.name === 'NS_ERROR_DOM_QUOTA_REACHED'
  ) {
    return true;
  }
  if (candidate.code === 22 || candidate.code === 1014) {
    return true;
  }
  if (
    typeof candidate.message === 'string' &&
    /quota\s*exceeded|storage\s*quota|NS_ERROR_DOM_QUOTA_REACHED/i.test(candidate.message)
  ) {
    return true;
  }
  if (candidate.cause && candidate.cause !== err) {
    return isQuotaExceededError(candidate.cause);
  }
  return false;
}

export interface StudioDbDriver {
  getAll(store: typeof STORE_PROJECTS | typeof STORE_SNAPSHOTS): Promise<unknown[]>;
  get(store: typeof STORE_PROJECTS | typeof STORE_SNAPSHOTS, key: string): Promise<unknown>;
  put(store: typeof STORE_PROJECTS | typeof STORE_SNAPSHOTS, value: unknown): Promise<void>;
  delete(store: typeof STORE_PROJECTS | typeof STORE_SNAPSHOTS, key: string): Promise<void>;
  getAllSnapshotsByProject(projectId: string): Promise<unknown[]>;
}

export interface StudioStorageAdapter {
  listStoredProjects(): Promise<StorageReadResult<Project[]>>;
  loadStoredProject(id: string): Promise<StorageReadResult<Project | undefined>>;
  saveStoredProject(project: Project): Promise<StorageWriteResult>;
  deleteStoredProject(id: string): Promise<StorageWriteResult>;
  saveStoredSnapshot(snapshot: ProjectSnapshot): Promise<StorageWriteResult>;
  listStoredSnapshots(projectId: string): Promise<StorageReadResult<ProjectSnapshot[]>>;
  getLastProjectId(): string | null;
}

export interface StudioStorageOptions {
  driver?: StudioDbDriver;
  localStorage?: Pick<Storage, 'getItem' | 'setItem'> | null;
}

function classifyStorageError(
  err: unknown,
  store: StorageStoreName,
  recordId?: string,
): StorageRecoveryIssue {
  if (err instanceof StudioStorageError) {
    return err.toIssue();
  }
  if (isQuotaExceededError(err)) {
    return {
      code: 'QUOTA_EXCEEDED',
      store,
      ...(recordId !== undefined ? { recordId } : {}),
      message:
        store === 'snapshots'
          ? 'Browser storage quota exceeded while saving project snapshot.'
          : 'Browser storage quota exceeded while saving project data.',
      recoverable: true,
      remediation:
        'Export your project as JSON or ZIP and delete unused projects or large embedded assets to free browser storage.',
    };
  }
  if (err instanceof UnsupportedSchemaVersionError) {
    return {
      code: 'UNSUPPORTED_SCHEMA_VERSION',
      store,
      ...(recordId !== undefined ? { recordId } : {}),
      message: err.message,
      recoverable: true,
      remediation:
        'Upgrade TemplateForge Studio to open this project or import a compatible project JSON backup.',
    };
  }
  const message = err instanceof Error && err.message ? err.message : 'Unexpected IndexedDB error.';
  const isUnavailable =
    typeof indexedDB === 'undefined' ||
    /indexeddb|not available|securityerror|private mode|blocked/i.test(message);

  return {
    code: isUnavailable ? 'STORAGE_UNAVAILABLE' : store === 'database' ? 'DB_OPEN_FAILED' : 'STORAGE_OPERATION_FAILED',
    store,
    ...(recordId !== undefined ? { recordId } : {}),
    message,
    recoverable: true,
    remediation:
      'Studio can continue in memory. Export your project as JSON or ZIP to avoid losing work.',
  };
}

function extractRecordId(raw: unknown, fallbackId?: string): string | undefined {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const id = (raw as { id?: unknown }).id;
    if (typeof id === 'string' && id.trim()) return id;
  }
  return fallbackId;
}

function parseAndMigrateProjectRecord(
  raw: unknown,
  fallbackId?: string,
): { ok: true; project: Project; warnings: string[] } | { ok: false; issue: StorageRecoveryIssue } {
  const recordId = extractRecordId(raw, fallbackId);
  let candidate: unknown = raw;

  if (typeof raw === 'string') {
    try {
      candidate = JSON.parse(raw);
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Malformed JSON';
      return {
        ok: false,
        issue: {
          code: 'CORRUPTED_RECORD',
          store: 'projects',
          ...(recordId !== undefined ? { recordId } : {}),
          message: `Corrupted JSON project record${recordId ? ` (${recordId})` : ''}: ${detail}`,
          recoverable: true,
          remediation:
            'Skipped the corrupted record so Studio can continue. Re-import from a valid JSON backup if needed.',
        },
      };
    }
  }

  try {
    const migrated = migrateProject(candidate);
    return { ok: true, project: migrated.project, warnings: migrated.warnings };
  } catch (err) {
    if (err instanceof UnsupportedSchemaVersionError) {
      return {
        ok: false,
        issue: {
          code: 'UNSUPPORTED_SCHEMA_VERSION',
          store: 'projects',
          ...(recordId !== undefined ? { recordId } : {}),
          message: err.message,
          recoverable: true,
          remediation:
            'Upgrade TemplateForge Studio to open this project or import a compatible project JSON backup.',
        },
      };
    }
    const detail = err instanceof Error ? err.message : 'Invalid project schema';
    return {
      ok: false,
      issue: {
        code: 'CORRUPTED_RECORD',
        store: 'projects',
        ...(recordId !== undefined ? { recordId } : {}),
        message: `Corrupted project record${recordId ? ` (${recordId})` : ''}: ${detail}`,
        recoverable: true,
        remediation:
          'Skipped the corrupted record so Studio can continue. Re-import from a valid JSON backup if needed.',
      },
    };
  }
}

function parseAndMigrateSnapshotRecord(
  raw: unknown,
): { ok: true; snapshot: ProjectSnapshot; warnings: string[] } | { ok: false; issue: StorageRecoveryIssue } {
  const recordId = extractRecordId(raw);
  let candidate: unknown = raw;

  if (typeof raw === 'string') {
    try {
      candidate = JSON.parse(raw);
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Malformed JSON';
      return {
        ok: false,
        issue: {
          code: 'CORRUPTED_RECORD',
          store: 'snapshots',
          ...(recordId !== undefined ? { recordId } : {}),
          message: `Corrupted JSON snapshot record${recordId ? ` (${recordId})` : ''}: ${detail}`,
          recoverable: true,
          remediation: 'Skipped the corrupted snapshot record while keeping healthy snapshots available.',
        },
      };
    }
  }

  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
    return {
      ok: false,
      issue: {
        code: 'CORRUPTED_RECORD',
        store: 'snapshots',
        ...(recordId !== undefined ? { recordId } : {}),
        message: 'Corrupted snapshot record: expected an object.',
        recoverable: true,
        remediation: 'Skipped the corrupted snapshot record while keeping healthy snapshots available.',
      },
    };
  }

  const snapObj = candidate as Record<string, unknown>;
  if (
    typeof snapObj.id !== 'string' ||
    !snapObj.id ||
    typeof snapObj.projectId !== 'string' ||
    !snapObj.projectId ||
    typeof snapObj.createdAt !== 'string' ||
    !snapObj.createdAt
  ) {
    return {
      ok: false,
      issue: {
        code: 'CORRUPTED_RECORD',
        store: 'snapshots',
        ...(recordId !== undefined ? { recordId } : {}),
        message: `Corrupted snapshot metadata${recordId ? ` (${recordId})` : ''}.`,
        recoverable: true,
        remediation: 'Skipped the corrupted snapshot record while keeping healthy snapshots available.',
      },
    };
  }

  const migratedProject = parseAndMigrateProjectRecord(snapObj.project, snapObj.projectId);
  if (!migratedProject.ok) {
    return {
      ok: false,
      issue: {
        ...migratedProject.issue,
        store: 'snapshots',
        recordId: snapObj.id,
        message: `Corrupted snapshot "${snapObj.id}": ${migratedProject.issue.message}`,
      },
    };
  }

  return {
    ok: true,
    snapshot: {
      id: snapObj.id,
      projectId: snapObj.projectId,
      label: typeof snapObj.label === 'string' ? snapObj.label : 'Snapshot',
      createdAt: snapObj.createdAt,
      project: migratedProject.project,
    },
    warnings: migratedProject.warnings,
  };
}

function createIndexedDbDriver(): StudioDbDriver {
  let dbPromise: Promise<IDBPDatabase> | null = null;

  const getDb = (): Promise<IDBPDatabase> => {
    if (typeof indexedDB === 'undefined') {
      return Promise.reject(new Error('IndexedDB is not available in this runtime environment.'));
    }
    if (!dbPromise) {
      dbPromise = openDB(DB_NAME, DB_VERSION, {
        upgrade(db, oldVersion, _newVersion, transaction) {
          upgradeStudioDb(db, oldVersion, transaction as unknown as UpgradeableTransaction);
        },
      }).catch((err) => {
        dbPromise = null;
        throw err;
      });
    }
    return dbPromise;
  };

  return {
    async getAll(store) {
      const db = await getDb();
      return db.getAll(store);
    },
    async get(store, key) {
      const db = await getDb();
      return db.get(store, key);
    },
    async put(store, value) {
      const db = await getDb();
      await db.put(store, value);
    },
    async delete(store, key) {
      const db = await getDb();
      await db.delete(store, key);
    },
    async getAllSnapshotsByProject(projectId) {
      const db = await getDb();
      const index = db.transaction(STORE_SNAPSHOTS).store.index('projectId');
      return index.getAll(projectId);
    },
  };
}

function resolveLocalStorage(
  override?: Pick<Storage, 'getItem' | 'setItem'> | null,
): Pick<Storage, 'getItem' | 'setItem'> | null {
  if (override !== undefined) return override;
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function createStudioStorage(options: StudioStorageOptions = {}): StudioStorageAdapter {
  const driver = options.driver ?? createIndexedDbDriver();
  const storageRef = resolveLocalStorage(options.localStorage);

  async function pruneSnapshotsForQuotaRecovery(targetProjectId: string, sanitizedProject: Project): Promise<{
    recovered: boolean;
    prunedCount: number;
  }> {
    let rawSnapshots: unknown[] = [];
    try {
      rawSnapshots = await driver.getAll(STORE_SNAPSHOTS);
    } catch {
      return { recovered: false, prunedCount: 0 };
    }

    const candidates = rawSnapshots
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const obj = item as { id?: unknown; createdAt?: unknown };
        if (typeof obj.id !== 'string' || !obj.id) return null;
        return {
          id: obj.id,
          createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : '',
        };
      })
      .filter((entry): entry is { id: string; createdAt: string } => entry !== null)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    let prunedCount = 0;
    for (const candidate of candidates) {
      try {
        await driver.delete(STORE_SNAPSHOTS, candidate.id);
        prunedCount += 1;
      } catch {
        continue;
      }

      try {
        await driver.put(STORE_PROJECTS, sanitizedProject);
        try {
          storageRef?.setItem(LAST_PROJECT_KEY, targetProjectId);
        } catch {
          // ignore localStorage quota for last-project hint; never touch tf_preview_* keys
        }
        return { recovered: true, prunedCount };
      } catch (retryErr) {
        if (!isQuotaExceededError(retryErr)) {
          return { recovered: false, prunedCount };
        }
      }
    }

    return { recovered: false, prunedCount };
  }

  return {
    async listStoredProjects(): Promise<StorageReadResult<Project[]>> {
      try {
        const rawRecords = await driver.getAll(STORE_PROJECTS);
        const projects: Project[] = [];
        const warnings: string[] = [];
        const issues: StorageRecoveryIssue[] = [];

        for (const raw of rawRecords) {
          const parsed = parseAndMigrateProjectRecord(raw);
          if (parsed.ok) {
            projects.push(parsed.project);
            warnings.push(...parsed.warnings);
          } else {
            issues.push(parsed.issue);
          }
        }

        projects.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
        return { ok: true, data: projects, warnings, issues };
      } catch (err) {
        const issue = classifyStorageError(err, 'database');
        return { ok: false, data: [], warnings: [], issues: [issue], error: issue };
      }
    },

    async loadStoredProject(id: string): Promise<StorageReadResult<Project | undefined>> {
      try {
        const raw = await driver.get(STORE_PROJECTS, id);
        if (raw === undefined || raw === null) {
          return { ok: true, data: undefined, warnings: [], issues: [] };
        }
        const parsed = parseAndMigrateProjectRecord(raw, id);
        if (!parsed.ok) {
          return {
            ok: false,
            data: undefined,
            warnings: [],
            issues: [parsed.issue],
            error: parsed.issue,
          };
        }
        return {
          ok: true,
          data: parsed.project,
          warnings: parsed.warnings,
          issues: [],
        };
      } catch (err) {
        const issue = classifyStorageError(err, 'projects', id);
        return { ok: false, data: undefined, warnings: [], issues: [issue], error: issue };
      }
    },

    async saveStoredProject(project: Project): Promise<StorageWriteResult> {
      const sanitized = stripSecrets(project);
      try {
        await driver.put(STORE_PROJECTS, sanitized);
        try {
          storageRef?.setItem(LAST_PROJECT_KEY, sanitized.id);
        } catch {
          // ignore localStorage quota for last-project hint; never touch tf_preview_* keys
        }
        return { ok: true };
      } catch (err) {
        if (isQuotaExceededError(err)) {
          const recovery = await pruneSnapshotsForQuotaRecovery(sanitized.id, sanitized);
          if (recovery.recovered) {
            return {
              ok: true,
              recoveredFromQuota: true,
              prunedSnapshots: recovery.prunedCount,
            };
          }
          return {
            ok: false,
            prunedSnapshots: recovery.prunedCount,
            error: {
              code: 'QUOTA_EXCEEDED',
              store: 'projects',
              recordId: sanitized.id,
              message: `Browser storage quota exceeded while saving "${sanitized.name}".`,
              recoverable: true,
              remediation:
                'Export this project as JSON or ZIP and delete unused projects or large embedded assets to free browser storage.',
            },
          };
        }
        return {
          ok: false,
          error: classifyStorageError(err, 'projects', sanitized.id),
        };
      }
    },

    async deleteStoredProject(id: string): Promise<StorageWriteResult> {
      try {
        await driver.delete(STORE_PROJECTS, id);
        const snaps = await driver.getAllSnapshotsByProject(id).catch(() => []);
        for (const s of snaps) {
          const snapId = extractRecordId(s);
          if (snapId) {
            await driver.delete(STORE_SNAPSHOTS, snapId).catch(() => undefined);
          }
        }
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: classifyStorageError(err, 'projects', id),
        };
      }
    },

    async saveStoredSnapshot(snapshot: ProjectSnapshot): Promise<StorageWriteResult> {
      const sanitized: ProjectSnapshot = {
        ...snapshot,
        project: stripSecrets(snapshot.project),
      };
      try {
        await driver.put(STORE_SNAPSHOTS, sanitized);
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: classifyStorageError(err, 'snapshots', sanitized.id),
        };
      }
    },

    async listStoredSnapshots(projectId: string): Promise<StorageReadResult<ProjectSnapshot[]>> {
      try {
        const rawItems = await driver.getAllSnapshotsByProject(projectId);
        const snapshots: ProjectSnapshot[] = [];
        const warnings: string[] = [];
        const issues: StorageRecoveryIssue[] = [];

        for (const raw of rawItems) {
          const parsed = parseAndMigrateSnapshotRecord(raw);
          if (parsed.ok) {
            snapshots.push(parsed.snapshot);
            warnings.push(...parsed.warnings);
          } else {
            issues.push(parsed.issue);
          }
        }

        snapshots.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        return { ok: true, data: snapshots, warnings, issues };
      } catch (err) {
        const issue = classifyStorageError(err, 'snapshots', projectId);
        return { ok: false, data: [], warnings: [], issues: [issue], error: issue };
      }
    },

    getLastProjectId(): string | null {
      try {
        return storageRef?.getItem(LAST_PROJECT_KEY) ?? null;
      } catch {
        return null;
      }
    },
  };
}

let activeStorage: StudioStorageAdapter = createStudioStorage();

export function setStudioStorage(adapter: StudioStorageAdapter): void {
  activeStorage = adapter;
}

export function resetStudioStorage(): void {
  activeStorage = createStudioStorage();
}

export function listStoredProjects(): Promise<StorageReadResult<Project[]>> {
  return activeStorage.listStoredProjects();
}

export function loadStoredProject(id: string): Promise<StorageReadResult<Project | undefined>> {
  return activeStorage.loadStoredProject(id);
}

export function saveStoredProject(project: Project): Promise<StorageWriteResult> {
  return activeStorage.saveStoredProject(project);
}

export function deleteStoredProject(id: string): Promise<StorageWriteResult> {
  return activeStorage.deleteStoredProject(id);
}

export function saveStoredSnapshot(snapshot: ProjectSnapshot): Promise<StorageWriteResult> {
  return activeStorage.saveStoredSnapshot(snapshot);
}

export function listStoredSnapshots(projectId: string): Promise<StorageReadResult<ProjectSnapshot[]>> {
  return activeStorage.listStoredSnapshots(projectId);
}

export function getLastProjectId(): string | null {
  return activeStorage.getLastProjectId();
}
