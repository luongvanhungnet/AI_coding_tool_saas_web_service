import JSZip from 'jszip';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  createSnapshot,
  CURRENT_SCHEMA_VERSION,
  type Project,
  type ProjectSnapshot,
} from '@templateforge/core';
import { createProjectFromCompleteTemplate } from '@templateforge/templates';
import {
  createStudioStorage,
  DB_VERSION,
  isQuotaExceededError,
  LAST_PROJECT_KEY,
  resetStudioStorage,
  setStudioStorage,
  STORE_PROJECTS,
  STORE_SNAPSHOTS,
  upgradeStudioDb,
  type StudioDbDriver,
  type UpgradeableDb,
  type UpgradeableObjectStore,
  type UpgradeableTransaction,
} from '../src/storage/indexedDb';
import { sanitizeProjectForExport, useStudioStore } from '../src/store/useStudioStore';
import { previewNamespace } from '../src/utils/previewNamespace';

class MemoryLocalStorage implements Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  private readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  entries(): Array<[string, string]> {
    return Array.from(this.map.entries());
  }
}

interface FakeDriverOptions {
  failPutWith?: () => Error | null;
  failGetAllWith?: () => Error | null;
  maxBytes?: number;
}

class InMemoryStudioDbDriver implements StudioDbDriver {
  readonly projects = new Map<string, unknown>();
  readonly snapshots = new Map<string, unknown>();
  failPutWith?: () => Error | null;
  failGetAllWith?: () => Error | null;
  maxBytes?: number;

  constructor(options: FakeDriverOptions = {}) {
    this.failPutWith = options.failPutWith;
    this.failGetAllWith = options.failGetAllWith;
    this.maxBytes = options.maxBytes;
  }

  private currentByteSize(excluding?: { store: string; key: string }): number {
    let total = 0;
    for (const [k, v] of this.projects.entries()) {
      if (excluding?.store === STORE_PROJECTS && excluding.key === k) continue;
      total += JSON.stringify(v).length;
    }
    for (const [k, v] of this.snapshots.entries()) {
      if (excluding?.store === STORE_SNAPSHOTS && excluding.key === k) continue;
      total += JSON.stringify(v).length;
    }
    return total;
  }

  async getAll(store: typeof STORE_PROJECTS | typeof STORE_SNAPSHOTS): Promise<unknown[]> {
    const err = this.failGetAllWith?.();
    if (err) throw err;
    const target = store === STORE_PROJECTS ? this.projects : this.snapshots;
    return Array.from(target.values());
  }

  async get(store: typeof STORE_PROJECTS | typeof STORE_SNAPSHOTS, key: string): Promise<unknown> {
    const target = store === STORE_PROJECTS ? this.projects : this.snapshots;
    return target.get(key);
  }

  async put(store: typeof STORE_PROJECTS | typeof STORE_SNAPSHOTS, value: unknown): Promise<void> {
    const err = this.failPutWith?.();
    if (err) throw err;

    const id = String((value as { id?: string })?.id ?? '');
    const serializedLen = JSON.stringify(value).length;
    if (this.maxBytes !== undefined) {
      const nextSize = this.currentByteSize({ store, key: id }) + serializedLen;
      if (nextSize > this.maxBytes) {
        const quotaErr = new Error('The quota has been exceeded.');
        quotaErr.name = 'QuotaExceededError';
        throw quotaErr;
      }
    }

    const target = store === STORE_PROJECTS ? this.projects : this.snapshots;
    target.set(id, structuredClone(value));
  }

  async delete(store: typeof STORE_PROJECTS | typeof STORE_SNAPSHOTS, key: string): Promise<void> {
    const target = store === STORE_PROJECTS ? this.projects : this.snapshots;
    target.delete(key);
  }

  async getAllSnapshotsByProject(projectId: string): Promise<unknown[]> {
    const err = this.failGetAllWith?.();
    if (err) throw err;
    return Array.from(this.snapshots.values()).filter(
      (item) => item && typeof item === 'object' && (item as { projectId?: unknown }).projectId === projectId,
    );
  }
}

function makeLegacy090Project(id = 'legacy_proj_1'): Record<string, unknown> {
  return {
    schemaVersion: '0.9.0',
    id,
    name: 'Legacy 0.9 Store',
    theme: 'dark',
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-02T00:00:00.000Z',
    pages: [
      {
        id: 'page_home',
        name: 'Home',
        slug: 'home',
        rootComponentIds: ['comp_1'],
        components: {
          comp_1: {
            templateId: 'ui.heading',
            props: { text: 'Legacy Heading' },
          },
        },
      },
    ],
  };
}

function injectSecrets(project: Project): Project {
  const polluted = structuredClone(project) as unknown as Record<string, unknown>;
  polluted.apiKey = 'sk-test-top-level-secret-12345';
  polluted.deepseekApiKey = 'sk-deepseek-leaked-67890';
  polluted.keystorePassword = 'super-secret-keystore-pass';
  polluted.keyPassword = 'super-secret-key-pass';
  polluted.privateKey = '-----BEGIN PRIVATE KEY-----FAKE-----END PRIVATE KEY-----';
  polluted.secretKey = 'vnp-hash-secret-leaked-999';
  polluted.signingPassword = 'signing-pass-leaked';
  polluted.authToken = 'bearer-auth-token-leaked';

  const pages = polluted.pages as Array<Record<string, unknown>>;
  if (pages[0]) {
    const comps = pages[0].components as Record<string, Record<string, unknown>>;
    const firstCompKey = Object.keys(comps)[0];
    if (firstCompKey) {
      comps[firstCompKey].props = {
        ...(comps[firstCompKey].props as Record<string, unknown>),
        apiKey: 'sk-nested-component-prop-secret',
        authToken: 'nested-component-auth-token',
      };
    }
  }

  const collections = polluted.collections as Array<Record<string, unknown>>;
  if (collections[0]) {
    const seed = Array.isArray(collections[0].seedData)
      ? (collections[0].seedData as Array<Record<string, unknown>>)
      : [];
    seed.push({
      id: 'row_secret',
      title: 'Visible Row',
      secretKey: 'seed-secret-key-leak',
      deepseekApiKey: 'sk-seed-deepseek-leak',
    });
    collections[0].seedData = seed;
  }

  return polluted as unknown as Project;
}

describe('apps/studio IndexedDB storage adapter, versioned migration, quota recovery & export secret guard', () => {
  beforeEach(() => {
    resetStudioStorage();
  });

  it('upgrades IndexedDB schema cleanly from v0->v2 and v1->v2 without losing existing stores', () => {
    expect(DB_VERSION).toBeGreaterThanOrEqual(2);

    const makeMockStore = (): UpgradeableObjectStore & { indexes: Set<string> } => {
      const indexes = new Set<string>();
      return {
        indexes,
        indexNames: { contains: (name: string) => indexes.has(name) },
        createIndex: (name: string) => {
          indexes.add(name);
        },
      };
    };

    // Fresh DB (oldVersion = 0)
    const storesFresh = new Map<string, ReturnType<typeof makeMockStore>>();
    const freshDb: UpgradeableDb = {
      objectStoreNames: { contains: (name: string) => storesFresh.has(name) },
      createObjectStore: (name: string) => {
        const s = makeMockStore();
        storesFresh.set(name, s);
        return s;
      },
    };
    const freshTx: UpgradeableTransaction = {
      objectStore: (name: string) => storesFresh.get(name)!,
    };

    upgradeStudioDb(freshDb, 0, freshTx);
    expect(storesFresh.has(STORE_PROJECTS)).toBe(true);
    expect(storesFresh.has(STORE_SNAPSHOTS)).toBe(true);
    expect(storesFresh.get(STORE_PROJECTS)!.indexes.has('updatedAt')).toBe(true);
    expect(storesFresh.get(STORE_SNAPSHOTS)!.indexes.has('projectId')).toBe(true);
    expect(storesFresh.get(STORE_SNAPSHOTS)!.indexes.has('createdAt')).toBe(true);

    // Existing v1 DB (oldVersion = 1) already has projects & snapshots(projectId)
    const storesV1 = new Map<string, ReturnType<typeof makeMockStore>>();
    storesV1.set(STORE_PROJECTS, makeMockStore());
    const v1SnapStore = makeMockStore();
    v1SnapStore.indexes.add('projectId');
    storesV1.set(STORE_SNAPSHOTS, v1SnapStore);

    let createdNewStores = 0;
    const v1Db: UpgradeableDb = {
      objectStoreNames: { contains: (name: string) => storesV1.has(name) },
      createObjectStore: (name: string) => {
        createdNewStores += 1;
        const s = makeMockStore();
        storesV1.set(name, s);
        return s;
      },
    };
    const v1Tx: UpgradeableTransaction = {
      objectStore: (name: string) => storesV1.get(name)!,
    };

    upgradeStudioDb(v1Db, 1, v1Tx);
    expect(createdNewStores).toBe(0);
    expect(storesV1.get(STORE_PROJECTS)!.indexes.has('updatedAt')).toBe(true);
    expect(storesV1.get(STORE_SNAPSHOTS)!.indexes.has('projectId')).toBe(true);
    expect(storesV1.get(STORE_SNAPSHOTS)!.indexes.has('createdAt')).toBe(true);
  });

  it('migrates legacy 0.9.0 records on listStoredProjects, loadStoredProject, and listStoredSnapshots', async () => {
    const driver = new InMemoryStudioDbDriver();
    const ls = new MemoryLocalStorage();
    const storage = createStudioStorage({ driver, localStorage: ls });

    const legacy = makeLegacy090Project('legacy_1');
    driver.projects.set('legacy_1', legacy);

    const legacySnap = {
      id: 'snap_legacy_1',
      projectId: 'legacy_1',
      label: 'Legacy Snapshot',
      createdAt: '2025-01-02T00:00:00.000Z',
      project: makeLegacy090Project('legacy_1'),
    };
    driver.snapshots.set('snap_legacy_1', legacySnap);

    const listRes = await storage.listStoredProjects();
    expect(listRes.ok).toBe(true);
    expect(listRes.issues).toHaveLength(0);
    expect(listRes.data).toHaveLength(1);
    expect(listRes.data[0].schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(listRes.data[0].theme.mode).toBe('dark');
    expect(listRes.warnings.some((w) => w.includes('0.9.0'))).toBe(true);

    const loadRes = await storage.loadStoredProject('legacy_1');
    expect(loadRes.ok).toBe(true);
    expect(loadRes.data?.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(loadRes.data?.pages[0].components.comp_1.templateVersion).toBe('1.0.0');

    const snapsRes = await storage.listStoredSnapshots('legacy_1');
    expect(snapsRes.ok).toBe(true);
    expect(snapsRes.data).toHaveLength(1);
    expect(snapsRes.data[0].project.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('recovers from corrupted JSON, malformed objects, and unsupported 2.0.0 schema records without crashing', async () => {
    const driver = new InMemoryStudioDbDriver();
    const storage = createStudioStorage({ driver, localStorage: new MemoryLocalStorage() });

    const healthy = createEmptyProject({ id: 'healthy_1', name: 'Healthy App' });
    driver.projects.set('healthy_1', healthy);
    driver.projects.set('corrupt_json', '{not valid json!!!');
    driver.projects.set('corrupt_shape', { id: 'corrupt_shape', name: 'Broken', pages: [] });
    driver.projects.set('future_v2', {
      ...createEmptyProject({ id: 'future_v2', name: 'Future App' }),
      schemaVersion: '2.0.0',
    });

    const listRes = await storage.listStoredProjects();
    expect(listRes.ok).toBe(true);
    expect(listRes.data.map((p) => p.id)).toEqual(['healthy_1']);
    expect(listRes.issues).toHaveLength(3);
    expect(listRes.issues.map((i) => i.code).sort()).toEqual([
      'CORRUPTED_RECORD',
      'CORRUPTED_RECORD',
      'UNSUPPORTED_SCHEMA_VERSION',
    ]);
    expect(listRes.issues.every((i) => i.recoverable && i.remediation.length > 0)).toBe(true);

    // Direct load of a corrupted record returns typed recovery error instead of throwing
    const badLoad = await storage.loadStoredProject('corrupt_json');
    expect(badLoad.ok).toBe(false);
    expect(badLoad.data).toBeUndefined();
    expect(badLoad.error?.code).toBe('CORRUPTED_RECORD');
    expect(badLoad.error?.recordId).toBe('corrupt_json');

    const futureLoad = await storage.loadStoredProject('future_v2');
    expect(futureLoad.ok).toBe(false);
    expect(futureLoad.error?.code).toBe('UNSUPPORTED_SCHEMA_VERSION');

    // Corrupted snapshots are skipped while healthy snapshots load
    const goodSnap = createSnapshot(healthy, 'Good Snapshot');
    driver.snapshots.set(goodSnap.id, goodSnap);
    driver.snapshots.set('bad_snap', {
      id: 'bad_snap',
      projectId: 'healthy_1',
      label: 'Bad',
      createdAt: '2025-01-01T00:00:00.000Z',
      project: '{corrupted',
    });

    const snapsRes = await storage.listStoredSnapshots('healthy_1');
    expect(snapsRes.ok).toBe(true);
    expect(snapsRes.data).toHaveLength(1);
    expect(snapsRes.data[0].id).toBe(goodSnap.id);
    expect(snapsRes.issues).toHaveLength(1);
    expect(snapsRes.issues[0].code).toBe('CORRUPTED_RECORD');
  });

  it('detects QuotaExceededError variants and returns typed QUOTA_EXCEEDED error when storage stays full', async () => {
    const domQuota = new Error('Storage full');
    domQuota.name = 'QuotaExceededError';
    expect(isQuotaExceededError(domQuota)).toBe(true);
    expect(isQuotaExceededError({ name: 'NS_ERROR_DOM_QUOTA_REACHED' })).toBe(true);
    expect(isQuotaExceededError({ code: 22 })).toBe(true);
    expect(isQuotaExceededError(new Error('Normal error'))).toBe(false);

    const driver = new InMemoryStudioDbDriver({
      failPutWith: () => {
        const err = new Error('QuotaExceededError: storage limit reached');
        err.name = 'QuotaExceededError';
        return err;
      },
    });
    const storage = createStudioStorage({ driver, localStorage: new MemoryLocalStorage() });
    const proj = createEmptyProject({ id: 'p_quota', name: 'Quota Test' });

    const writeRes = await storage.saveStoredProject(proj);
    expect(writeRes.ok).toBe(false);
    expect(writeRes.error?.code).toBe('QUOTA_EXCEEDED');
    expect(writeRes.error?.store).toBe('projects');
    expect(writeRes.error?.recordId).toBe('p_quota');
    expect(writeRes.error?.recoverable).toBe(true);
    expect(writeRes.error?.remediation.length).toBeGreaterThan(10);

    const snapRes = await storage.saveStoredSnapshot(createSnapshot(proj, 'Snap'));
    expect(snapRes.ok).toBe(false);
    expect(snapRes.error?.code).toBe('QUOTA_EXCEEDED');
    expect(snapRes.error?.store).toBe('snapshots');
  });

  it('recovers automatically from QuotaExceededError by pruning oldest snapshots and retrying project save', async () => {
    const proj = createEmptyProject({ id: 'p_recover', name: 'Quota Recovery App' });
    const projBytes = JSON.stringify(proj).length;
    const snap1: ProjectSnapshot = {
      ...createSnapshot(proj, 'Old Snap 1'),
      id: 'snap_old_1',
      createdAt: '2025-01-01T00:00:00.000Z',
    };
    const snap2: ProjectSnapshot = {
      ...createSnapshot(proj, 'Old Snap 2'),
      id: 'snap_old_2',
      createdAt: '2025-01-02T00:00:00.000Z',
    };

    // Allow enough space for the two snapshots, or the updated project + 0..1 snapshots, but not all three simultaneously
    const snapBytes = JSON.stringify(snap1).length + JSON.stringify(snap2).length;
    const driver = new InMemoryStudioDbDriver({
      maxBytes: Math.max(snapBytes + 100, projBytes * 2),
    });
    driver.snapshots.set(snap1.id, snap1);
    driver.snapshots.set(snap2.id, snap2);

    // Grow project via a valid component prop so putting it with both snapshots exceeds maxBytes
    const updatedProj: Project = {
      ...proj,
      name: 'Quota Recovery App Updated',
      pages: [
        {
          ...proj.pages[0],
          rootComponentIds: ['note_block'],
          components: {
            note_block: {
              id: 'note_block',
              templateId: 'ui.text',
              templateVersion: '1.0.0',
              parentId: null,
              childIds: [],
              props: { text: 'Padding '.repeat(120) },
              style: {},
              events: [],
            },
          },
        },
      ],
    };

    const storage = createStudioStorage({ driver, localStorage: new MemoryLocalStorage() });
    const res = await storage.saveStoredProject(updatedProj);
    expect(res.ok).toBe(true);
    expect(res.recoveredFromQuota).toBe(true);
    expect(res.prunedSnapshots).toBeGreaterThanOrEqual(1);

    const reloaded = await storage.loadStoredProject('p_recover');
    expect(reloaded.ok).toBe(true);
    expect(reloaded.data?.name).toBe(updatedProj.name);
  });

  it('bootstraps useStudioStore cleanly when DB has corrupted records or throws on open, and surfaces quota errors on saveNow', async () => {
    // Case 1: DB fails to open completely -> Studio still initializes with starter project and records typed error
    const brokenDriver = new InMemoryStudioDbDriver({
      failGetAllWith: () => new Error('IndexedDB blocked in private mode'),
      failPutWith: () => {
        const err = new Error('QuotaExceededError');
        err.name = 'QuotaExceededError';
        return err;
      },
    });
    setStudioStorage(createStudioStorage({ driver: brokenDriver, localStorage: new MemoryLocalStorage() }));
    useStudioStore.setState({ initialized: false, storageError: null, storageIssues: [], notice: null });

    await useStudioStore.getState().init();
    expect(useStudioStore.getState().initialized).toBe(true);
    expect(useStudioStore.getState().history.present.pages.length).toBeGreaterThan(0);
    expect(useStudioStore.getState().storageError).not.toBeNull();
    expect(useStudioStore.getState().notice?.type).toBe('error');

    // Case 2: DB has 1 legacy 0.9.0 project + 1 corrupted record -> loads migrated project, skips corrupted record
    const mixedDriver = new InMemoryStudioDbDriver();
    mixedDriver.projects.set('legacy_boot', makeLegacy090Project('legacy_boot'));
    mixedDriver.projects.set('corrupt_boot', '{broken');
    const ls = new MemoryLocalStorage();
    ls.setItem(LAST_PROJECT_KEY, 'legacy_boot');

    setStudioStorage(createStudioStorage({ driver: mixedDriver, localStorage: ls }));
    useStudioStore.setState({ initialized: false, storageError: null, storageIssues: [], notice: null });

    await useStudioStore.getState().init();
    const state = useStudioStore.getState();
    expect(state.initialized).toBe(true);
    expect(state.history.present.id).toBe('legacy_boot');
    expect(state.history.present.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(state.storageIssues).toHaveLength(1);
    expect(state.storageIssues[0].code).toBe('CORRUPTED_RECORD');

    // Case 3: saveNow hits QuotaExceededError -> keeps dirty=true, sets storageError, does not crash
    mixedDriver.failPutWith = () => {
      const err = new Error('Storage full');
      err.name = 'QuotaExceededError';
      return err;
    };
    useStudioStore.getState().renameProject('Renamed Under Quota Pressure');
    const saveRes = await useStudioStore.getState().saveNow('Manual Save');
    expect(saveRes.ok).toBe(false);
    expect(saveRes.error?.code).toBe('QUOTA_EXCEEDED');
    expect(useStudioStore.getState().dirty).toBe(true);
    expect(useStudioStore.getState().storageError?.code).toBe('QUOTA_EXCEEDED');
    expect(useStudioStore.getState().notice?.type).toBe('error');
  });

  it('strips secrets across IndexedDB persistence and JSON, TXT, Source ZIP, and Full-Stack ZIP exports', async () => {
    const driver = new InMemoryStudioDbDriver();
    const storage = createStudioStorage({ driver, localStorage: new MemoryLocalStorage() });
    setStudioStorage(storage);

    const baseProject = createProjectFromCompleteTemplate('project.expense_manager', 'Secret Guard App');
    const polluted = injectSecrets(baseProject);

    // Verify helper strips all secrets
    const sanitized = sanitizeProjectForExport(polluted);
    const sanitizedText = JSON.stringify(sanitized);
    const secretLiterals = [
      'sk-test-top-level-secret-12345',
      'sk-deepseek-leaked-67890',
      'super-secret-keystore-pass',
      'super-secret-key-pass',
      'BEGIN PRIVATE KEY',
      'vnp-hash-secret-leaked-999',
      'signing-pass-leaked',
      'bearer-auth-token-leaked',
      'sk-nested-component-prop-secret',
      'nested-component-auth-token',
      'seed-secret-key-leak',
      'sk-seed-deepseek-leak',
    ];
    for (const secret of secretLiterals) {
      expect(sanitizedText).not.toContain(secret);
    }

    // Load polluted project into store & save to IndexedDB
    useStudioStore.setState({
      initialized: true,
      projects: [polluted],
      history: { past: [], present: polluted, future: [] },
      snapshots: [],
      selectedPageId: polluted.pages[0].id,
      selectedComponentId: null,
      dirty: true,
    });

    const saveRes = await useStudioStore.getState().saveNow('Clean Snapshot');
    expect(saveRes.ok).toBe(true);

    // Persisted IndexedDB project & snapshot must have zero secrets
    const rawStoredProject = JSON.stringify(driver.projects.get(polluted.id));
    const rawStoredSnapshots = JSON.stringify(Array.from(driver.snapshots.values()));
    for (const secret of secretLiterals) {
      expect(rawStoredProject).not.toContain(secret);
      expect(rawStoredSnapshots).not.toContain(secret);
    }

    // 1. JSON export path
    const exportedJson = useStudioStore.getState().exportProjectJson();
    for (const secret of secretLiterals) {
      expect(exportedJson).not.toContain(secret);
    }
    expect(JSON.parse(exportedJson).name).toBe('Secret Guard App');

    // 2. TXT / DSL command export path
    const exportedTxt = useStudioStore.getState().exportCommandTxt();
    for (const secret of secretLiterals) {
      expect(exportedTxt).not.toContain(secret);
    }
    expect(exportedTxt).toContain('Secret Guard App');

    // 3. Source ZIP export path
    const sourceZipBytes = await useStudioStore.getState().exportSourceZip();
    const sourceZip = await JSZip.loadAsync(sourceZipBytes);
    const sourceFileNames = Object.keys(sourceZip.files);
    expect(sourceFileNames.length).toBeGreaterThan(5);
    for (const fileName of sourceFileNames) {
      const entry = sourceZip.files[fileName];
      if (entry.dir) continue;
      const content = await entry.async('string');
      for (const secret of secretLiterals) {
        expect(content).not.toContain(secret);
      }
    }

    // 4. Full-Stack ZIP export path
    const fullStackZipBytes = await useStudioStore.getState().exportFullStackZip();
    const fullStackZip = await JSZip.loadAsync(fullStackZipBytes);
    const fullStackFileNames = Object.keys(fullStackZip.files);
    expect(fullStackFileNames.length).toBeGreaterThan(10);
    for (const fileName of fullStackFileNames) {
      const entry = fullStackZip.files[fileName];
      if (entry.dir) continue;
      const content = await entry.async('string');
      for (const secret of secretLiterals) {
        expect(content).not.toContain(secret);
      }
    }
  });

  it('preserves isolated operational preview storage (tf_preview_<projectId>) across design modifications, saves, and quota failures', async () => {
    const driver = new InMemoryStudioDbDriver();
    const ls = new MemoryLocalStorage();
    setStudioStorage(createStudioStorage({ driver, localStorage: ls }));

    const storeProject = createProjectFromCompleteTemplate('project.ecommerce_store', 'Preview Isolation Shop');
    const previewKey = previewNamespace(storeProject);
    expect(previewKey.startsWith(`tf_preview_${storeProject.id}_`)).toBe(true);

    const previewPayload = JSON.stringify({
      orders: [{ id: 'ord_live_1', total: 499000, status: 'paid' }],
      cart: [{ productId: 'prod_1', qty: 2 }],
    });
    ls.setItem(previewKey, previewPayload);

    useStudioStore.setState({
      initialized: true,
      projects: [storeProject],
      history: { past: [], present: storeProject, future: [] },
      snapshots: [],
      selectedPageId: storeProject.pages[0].id,
      selectedComponentId: null,
      dirty: false,
    });

    // Design modifications: rename project, change theme color, save to IndexedDB
    useStudioStore.getState().renameProject('Preview Isolation Shop Redesigned');
    useStudioStore.getState().commitProjectUpdate((draft) => {
      draft.theme.primaryColor = '#10B981';
    });
    const saveRes = await useStudioStore.getState().saveNow('Design Rev 1');
    expect(saveRes.ok).toBe(true);

    // Preview namespace key and stored operational preview data must remain identical and intact
    const afterDesignKey = previewNamespace(useStudioStore.getState().history.present);
    expect(afterDesignKey).toBe(previewKey);
    expect(ls.getItem(previewKey)).toBe(previewPayload);

    // Even when storage hits QuotaExceededError and attempts snapshot pruning recovery, preview data stays untouched
    driver.failPutWith = () => {
      const err = new Error('QuotaExceededError');
      err.name = 'QuotaExceededError';
      return err;
    };
    const quotaSave = await useStudioStore.getState().saveNow('Design Rev 2');
    expect(quotaSave.ok).toBe(false);
    expect(quotaSave.error?.code).toBe('QUOTA_EXCEEDED');
    expect(ls.getItem(previewKey)).toBe(previewPayload);
  });

  it('invokes migrateProject across openProject, restoreSnapshot, and importProjectJson and rejects corrupted open without crashing', async () => {
    const driver = new InMemoryStudioDbDriver();
    const storage = createStudioStorage({ driver, localStorage: new MemoryLocalStorage() });
    setStudioStorage(storage);

    const healthy = createEmptyProject({ id: 'open_healthy', name: 'Open Healthy' });
    driver.projects.set('open_healthy', healthy);
    driver.projects.set('open_legacy', makeLegacy090Project('open_legacy'));
    driver.projects.set('open_corrupt', '{bad-json');

    useStudioStore.setState({
      initialized: true,
      projects: [healthy],
      history: { past: [], present: healthy, future: [] },
      snapshots: [],
      selectedPageId: healthy.pages[0].id,
      selectedComponentId: null,
      dirty: false,
      storageError: null,
      storageIssues: [],
    });

    // Opening a corrupted project reports typed error and keeps current healthy project intact
    await useStudioStore.getState().openProject('open_corrupt');
    expect(useStudioStore.getState().history.present.id).toBe('open_healthy');
    expect(useStudioStore.getState().storageError?.code).toBe('CORRUPTED_RECORD');

    // Opening a legacy 0.9.0 project migrates it cleanly to current schema version
    await useStudioStore.getState().openProject('open_legacy');
    expect(useStudioStore.getState().history.present.id).toBe('open_legacy');
    expect(useStudioStore.getState().history.present.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(useStudioStore.getState().history.present.theme.mode).toBe('dark');

    // Restoring an in-memory legacy snapshot invokes migrateProject()
    useStudioStore.setState({
      snapshots: [
        {
          id: 'snap_mem_legacy',
          projectId: 'open_legacy',
          label: 'Memory Legacy Snapshot',
          createdAt: '2025-01-03T00:00:00.000Z',
          project: makeLegacy090Project('open_legacy') as unknown as Project,
        },
      ],
    });
    await useStudioStore.getState().restoreSnapshot('snap_mem_legacy');
    expect(useStudioStore.getState().history.present.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(useStudioStore.getState().dirty).toBe(false);

    // Importing legacy JSON with embedded secrets migrates & strips secrets
    const legacyWithSecret = {
      ...makeLegacy090Project('imported_legacy'),
      apiKey: 'sk-imported-secret-should-strip',
    };
    const importRes = await useStudioStore.getState().importProjectJson(JSON.stringify(legacyWithSecret));
    expect(importRes.ok).toBe(true);
    expect(useStudioStore.getState().history.present.id).toBe('imported_legacy');
    expect(useStudioStore.getState().history.present.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(JSON.stringify(useStudioStore.getState().history.present)).not.toContain('sk-imported-secret-should-strip');

    // Importing when quota is exceeded fails gracefully with error message instead of throwing
    driver.failPutWith = () => {
      const err = new Error('QuotaExceededError');
      err.name = 'QuotaExceededError';
      return err;
    };
    const quotaImport = await useStudioStore
      .getState()
      .importProjectJson(JSON.stringify(makeLegacy090Project('imported_quota')));
    expect(quotaImport.ok).toBe(false);
    expect(quotaImport.error).toMatch(/quota/i);
  });
});
