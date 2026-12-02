import { create } from 'zustand';
import {
  applyCommands,
  Command,
  createEmptyProject,
  createHistoryState,
  createSnapshot,
  deepClone,
  HistoryState,
  migrateProject,
  parseCommandScript,
  Project,
  ProjectAsset,
  ProjectAuditResultSchema,
  type ProjectAuditInput,
  type ProjectAuditResult,
  ProjectSnapshot,
  pushHistory,
  redoHistory,
  stripSecrets,
  undoHistory,
} from '@templateforge/core';
import { createProjectFromCompleteTemplate, defaultRegistry } from '@templateforge/templates';
import {
  exportCommandTxt as generatorExportCommandTxt,
  exportProjectJson as generatorExportProjectJson,
  generateFullStackZip as generatorGenerateFullStackZip,
  generateSourceZip as generatorGenerateSourceZip,
} from '@templateforge/generator';
import {
  deleteStoredProject,
  getLastProjectId,
  listStoredProjects,
  listStoredSnapshots,
  loadStoredProject,
  saveStoredProject,
  saveStoredSnapshot,
  type StorageRecoveryIssue,
  type StorageWriteResult,
} from '../storage/indexedDb';

export function sanitizeProjectForExport(project: Project): Project {
  return stripSecrets(project);
}

export type EditorMode = 'design' | 'preview' | 'store-admin' | 'commands' | 'data' | 'publish';
export type ViewportSize = 'desktop' | 'tablet' | 'mobile';
export type MobileSheet = 'none' | 'templates' | 'inspector' | 'pages' | 'ai';

export interface StudioNotice {
  id: string;
  text: string;
  type: 'info' | 'success' | 'error';
}

type AuditSession =
  | { status: 'running'; base: Project }
  | { status: 'complete'; base: Project; report: ProjectAuditResult; applied?: boolean }
  | { status: 'error'; base: Project; message: string };

interface StudioState {
  auditSession: AuditSession | null;
  runProjectAudit: (input: Omit<ProjectAuditInput, 'project'>) => Promise<void>;
  applyVerifiedAudit: () => Promise<void>;
  initialized: boolean;
  projects: Project[];
  history: HistoryState;
  snapshots: ProjectSnapshot[];
  selectedPageId: string;
  selectedComponentId: string | null;
  editorMode: EditorMode;
  viewport: ViewportSize;
  aiPanelOpen: boolean;
  mobileSheet: MobileSheet;
  dirty: boolean;
  lastSavedAt: string | null;
  notice: StudioNotice | null;
  storageError: StorageRecoveryIssue | null;
  storageIssues: StorageRecoveryIssue[];

  init: () => Promise<void>;
  notify: (text: string, type?: 'info' | 'success' | 'error') => void;
  clearNotice: () => void;
  clearStorageError: () => void;

  createProject: (templateId: string | 'blank', name?: string) => Promise<void>;
  openProject: (id: string) => Promise<void>;
  renameProject: (name: string) => void;
  duplicateCurrentProject: () => Promise<void>;
  deleteCurrentProject: () => Promise<void>;
  saveNow: (snapshotLabel?: string) => Promise<StorageWriteResult>;
  restoreSnapshot: (snapshotId: string) => Promise<void>;
  importProjectJson: (rawJson: string) => Promise<{ ok: boolean; error?: string }>;
  exportProjectJson: () => string;
  exportCommandTxt: () => string;
  exportSourceZip: () => Promise<Uint8Array>;
  exportFullStackZip: () => Promise<Uint8Array>;

  undo: () => void;
  redo: () => void;

  dispatchCommands: (commands: Command[]) => { ok: boolean; errors: string[] };
  applyCommandScript: (script: string) => { ok: boolean; errors: string[] };
  commitProjectUpdate: (mutator: (draft: Project) => void) => void;

  addComponent: (
    templateId: string,
    options?: {
      pageId?: string;
      parentId?: string | null;
      componentId?: string;
      index?: number;
      props?: Record<string, unknown>;
    },
  ) => { ok: boolean; componentId?: string; errors: string[] };
  updateComponentProps: (
    componentId: string,
    props: Record<string, unknown>,
  ) => { ok: boolean; errors: string[] };
  removeComponent: (componentId: string) => { ok: boolean; errors: string[] };

  selectPage: (pageId: string) => void;
  setActivePage: (pageId: string) => void;
  selectComponent: (componentId: string | null) => void;
  setEditorMode: (mode: EditorMode) => void;
  setViewport: (vp: ViewportSize) => void;
  setAiPanelOpen: (open: boolean) => void;
  setMobileSheet: (sheet: MobileSheet) => void;

  addAsset: (asset: ProjectAsset) => void;
  removeAsset: (assetId: string) => void;
}

let autosaveTimer: number | null = null;

function scheduleAutosave(getState: () => StudioState) {
  if (typeof window === 'undefined') return;
  if (autosaveTimer !== null) window.clearTimeout(autosaveTimer);
  autosaveTimer = window.setTimeout(() => {
    void getState().saveNow();
  }, 450);
}

function reconcileSelection(
  project: Project,
  desiredPageId: string,
  desiredComponentId: string | null,
): { selectedPageId: string; selectedComponentId: string | null } {
  const activePage = project.pages.find((p) => p.id === desiredPageId) ?? project.pages[0];
  const selectedPageId = activePage?.id || 'page_1';
  const selectedComponentId =
    desiredComponentId && activePage?.components[desiredComponentId] ? desiredComponentId : null;
  return { selectedPageId, selectedComponentId };
}

const initialProject = createProjectFromCompleteTemplate('project.expense_manager');

export const useStudioStore = create<StudioState>((set, get) => ({
  initialized: false,
  auditSession: null,
  projects: [initialProject],
  history: createHistoryState(initialProject),
  snapshots: [],
  selectedPageId: initialProject.pages[0].id,
  selectedComponentId: null,
  editorMode: 'design',
  viewport: 'desktop',
  aiPanelOpen: false,
  mobileSheet: 'none',
  dirty: false,
  lastSavedAt: null,
  notice: null,
  storageError: null,
  storageIssues: [],

  notify: (text, type = 'info') => {
    const id = `n_${Date.now()}`;
    set({ notice: { id, text, type } });
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        if (get().notice?.id === id) set({ notice: null });
      }, 4000);
    }
  },

  clearNotice: () => set({ notice: null }),
  clearStorageError: () => set({ storageError: null }),

  init: async () => {
    if (get().initialized) return;
    try {
      const listRes = await listStoredProjects();
      const issues: StorageRecoveryIssue[] = [...listRes.issues];
      let stored = listRes.data;
      let primaryError: StorageRecoveryIssue | null = listRes.error ?? issues[0] ?? null;

      if (!listRes.ok) {
        const fallback = createProjectFromCompleteTemplate('project.expense_manager');
        set({
          initialized: true,
          projects: [fallback],
          history: createHistoryState(fallback),
          snapshots: [],
          selectedPageId: fallback.pages[0]?.id || 'page_1',
          selectedComponentId: null,
          dirty: false,
          lastSavedAt: null,
          storageError: primaryError,
          storageIssues: issues,
        });
        if (primaryError) {
          get().notify(`${primaryError.message} ${primaryError.remediation}`, 'error');
        }
        return;
      }

      if (stored.length === 0) {
        const starter = createProjectFromCompleteTemplate('project.expense_manager');
        const saveRes = await saveStoredProject(starter);
        if (saveRes.ok) {
          const snap = createSnapshot(starter, 'Initial starter project');
          const snapSaveRes = await saveStoredSnapshot(snap);
          if (!snapSaveRes.ok && snapSaveRes.error) {
            issues.push(snapSaveRes.error);
            primaryError = primaryError ?? snapSaveRes.error;
          }
        } else if (saveRes.error) {
          issues.push(saveRes.error);
          primaryError = saveRes.error;
        }
        stored = [starter];
      }

      const lastId = getLastProjectId();
      const active = (lastId ? stored.find((p) => p.id === lastId) : undefined) ?? stored[0];
      const snapsRes = await listStoredSnapshots(active.id);
      if (snapsRes.issues.length > 0) {
        issues.push(...snapsRes.issues);
        primaryError = primaryError ?? snapsRes.issues[0];
      }

      set({
        initialized: true,
        projects: stored,
        history: createHistoryState(active),
        snapshots: snapsRes.data,
        selectedPageId: active.pages[0]?.id || 'page_1',
        selectedComponentId: null,
        dirty: false,
        lastSavedAt: active.updatedAt,
        storageError: primaryError,
        storageIssues: issues,
      });

      if (primaryError) {
        get().notify(
          issues.length > 1
            ? `Recovered Studio startup (${issues.length} storage issues skipped). ${primaryError.remediation}`
            : `${primaryError.message} ${primaryError.remediation}`,
          'error',
        );
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unexpected storage error during Studio startup.';
      const issue: StorageRecoveryIssue = {
        code: 'STORAGE_OPERATION_FAILED',
        store: 'database',
        message,
        recoverable: true,
        remediation: 'Studio started with an in-memory project. Export as JSON or ZIP to back up your work.',
      };
      set({ initialized: true, storageError: issue, storageIssues: [issue] });
      get().notify(`${issue.message} ${issue.remediation}`, 'error');
    }
  },

  createProject: async (templateId, name) => {
    const cleanName = name?.trim();
    const project =
      templateId === 'blank'
        ? createEmptyProject({ name: cleanName || 'New Business App' })
        : createProjectFromCompleteTemplate(templateId, cleanName);

    const saveRes = await saveStoredProject(project);
    const snap = createSnapshot(project, 'Project created');
    let snapshots: ProjectSnapshot[] = [];
    if (saveRes.ok) {
      const snapRes = await saveStoredSnapshot(snap);
      if (snapRes.ok) snapshots = [snap];
    }
    const listRes = await listStoredProjects();
    const projects = listRes.data.length > 0 ? listRes.data : [project, ...get().projects];

    set({
      projects,
      history: createHistoryState(project),
      snapshots,
      selectedPageId: project.pages[0]?.id || 'page_1',
      selectedComponentId: null,
      dirty: !saveRes.ok,
      lastSavedAt: saveRes.ok ? project.updatedAt : null,
      storageError: saveRes.ok ? null : (saveRes.error ?? null),
    });

    if (!saveRes.ok && saveRes.error) {
      get().notify(`${saveRes.error.message} ${saveRes.error.remediation}`, 'error');
      return;
    }
    get().notify(`Created project "${project.name}"`, 'success');
  },

  openProject: async (id) => {
    const loadedRes = await loadStoredProject(id);
    if (!loadedRes.ok) {
      const err = loadedRes.error ?? null;
      set({
        storageError: err,
        storageIssues: loadedRes.issues,
      });
      get().notify(
        err ? `${err.message} ${err.remediation}` : 'Could not open project due to a storage error.',
        'error',
      );
      return;
    }
    const loaded = loadedRes.data;
    if (!loaded) return;
    const snapsRes = await listStoredSnapshots(loaded.id);
    set({
      history: createHistoryState(loaded),
      snapshots: snapsRes.data,
      selectedPageId: loaded.pages[0]?.id || 'page_1',
      selectedComponentId: null,
      dirty: false,
      lastSavedAt: loaded.updatedAt,
      storageError: snapsRes.error ?? null,
      storageIssues: snapsRes.issues,
    });
    get().notify(
      loadedRes.warnings.length > 0
        ? `Opened "${loaded.name}" (${loadedRes.warnings[0]})`
        : `Opened "${loaded.name}"`,
      'info',
    );
  },

  renameProject: (name) => {
    const clean = name.trim();
    if (!clean) return;
    get().commitProjectUpdate((draft) => {
      draft.name = clean;
      draft.androidConfig.appName = clean.slice(0, 40);
      draft.webPublishConfig.siteTitle = clean;
    });
  },

  duplicateCurrentProject: async () => {
    const current = stripSecrets(deepClone(get().history.present));
    const now = new Date().toISOString();
    current.id = `${current.id}-copy-${Math.random().toString(36).slice(2, 6)}`;
    current.name = `${current.name} (Copy)`;
    current.createdAt = now;
    current.updatedAt = now;
    const saveRes = await saveStoredProject(current);
    const snap = createSnapshot(current, 'Duplicated project');
    let snapshots: ProjectSnapshot[] = [];
    if (saveRes.ok) {
      const snapRes = await saveStoredSnapshot(snap);
      if (snapRes.ok) snapshots = [snap];
    }
    const listRes = await listStoredProjects();
    const projects = listRes.data.length > 0 ? listRes.data : [current, ...get().projects];
    set({
      projects,
      history: createHistoryState(current),
      snapshots,
      selectedPageId: current.pages[0]?.id || 'page_1',
      selectedComponentId: null,
      dirty: !saveRes.ok,
      lastSavedAt: saveRes.ok ? now : null,
      storageError: saveRes.ok ? null : (saveRes.error ?? null),
    });
    if (!saveRes.ok && saveRes.error) {
      get().notify(`${saveRes.error.message} ${saveRes.error.remediation}`, 'error');
      return;
    }
    get().notify(`Duplicated as "${current.name}"`, 'success');
  },

  deleteCurrentProject: async () => {
    const current = get().history.present;
    const remaining = get().projects.filter((p) => p.id !== current.id);
    await deleteStoredProject(current.id);

    let next: Project;
    if (remaining.length > 0) {
      next = migrateProject(remaining[0]).project;
    } else {
      next = createProjectFromCompleteTemplate('project.expense_manager');
      await saveStoredProject(next);
    }
    const listRes = await listStoredProjects();
    const snapsRes = await listStoredSnapshots(next.id);
    set({
      projects: listRes.data.length > 0 ? listRes.data : [next],
      history: createHistoryState(next),
      snapshots: snapsRes.data,
      selectedPageId: next.pages[0]?.id || 'page_1',
      selectedComponentId: null,
      dirty: false,
      storageError: listRes.error ?? snapsRes.error ?? null,
    });
    get().notify(`Deleted "${current.name}"`, 'info');
  },

  saveNow: async (snapshotLabel) => {
    const current = stripSecrets(get().history.present);
    current.updatedAt = new Date().toISOString();
    const saveRes = await saveStoredProject(current);
    if (!saveRes.ok) {
      set({
        dirty: true,
        storageError: saveRes.error ?? null,
      });
      if (saveRes.error) {
        get().notify(`${saveRes.error.message} ${saveRes.error.remediation}`, 'error');
      }
      return saveRes;
    }

    let snapshots = get().snapshots;
    let snapError: StorageRecoveryIssue | null = null;
    if (snapshotLabel) {
      const snap = createSnapshot(current, snapshotLabel);
      const snapSaveRes = await saveStoredSnapshot(snap);
      if (snapSaveRes.ok) {
        const snapsRes = await listStoredSnapshots(current.id);
        snapshots = snapsRes.data;
      } else {
        snapError = snapSaveRes.error ?? null;
      }
    }

    const listRes = await listStoredProjects();
    set({
      projects: listRes.data.length > 0 ? listRes.data : get().projects,
      snapshots,
      dirty: false,
      lastSavedAt: current.updatedAt,
      storageError: snapError,
    });

    if (snapError) {
      get().notify(`${snapError.message} ${snapError.remediation}`, 'error');
    } else if (saveRes.recoveredFromQuota) {
      get().notify(
        `Recovered browser storage by pruning ${saveRes.prunedSnapshots ?? 0} old snapshot(s) and saved "${current.name}".`,
        'info',
      );
    } else if (snapshotLabel) {
      get().notify(`Saved snapshot "${snapshotLabel}"`, 'success');
    }
    return saveRes;
  },

  restoreSnapshot: async (snapshotId) => {
    const snap = get().snapshots.find((s) => s.id === snapshotId);
    if (!snap) return;
    let restored: Project;
    try {
      restored = migrateProject(deepClone(snap.project)).project;
    } catch (err) {
      const issue: StorageRecoveryIssue = {
        code: 'CORRUPTED_RECORD',
        store: 'snapshots',
        recordId: snap.id,
        message: err instanceof Error ? err.message : 'Snapshot payload is corrupted.',
        recoverable: true,
        remediation: 'Choose another snapshot or import a valid JSON backup.',
      };
      set({ storageError: issue });
      get().notify(`${issue.message} ${issue.remediation}`, 'error');
      return;
    }
    restored.updatedAt = new Date().toISOString();
    set((state) => ({
      history: pushHistory(state.history, restored),
      selectedPageId: restored.pages[0]?.id || 'page_1',
      selectedComponentId: null,
      dirty: true,
    }));
    const saveRes = await saveStoredProject(restored);
    const listRes = await listStoredProjects();
    set({
      projects: listRes.data.length > 0 ? listRes.data : get().projects,
      dirty: !saveRes.ok,
      lastSavedAt: saveRes.ok ? restored.updatedAt : get().lastSavedAt,
      storageError: saveRes.ok ? null : (saveRes.error ?? null),
    });
    if (!saveRes.ok && saveRes.error) {
      get().notify(`${saveRes.error.message} ${saveRes.error.remediation}`, 'error');
      return;
    }
    get().notify(`Restored snapshot "${snap.label}"`, 'success');
  },

  importProjectJson: async (rawJson) => {
    try {
      const parsed = JSON.parse(rawJson);
      const { project, warnings } = migrateProject(parsed);
      const saveRes = await saveStoredProject(project);
      if (!saveRes.ok) {
        const msg = saveRes.error
          ? `${saveRes.error.message} ${saveRes.error.remediation}`
          : 'Could not persist imported project.';
        set({ storageError: saveRes.error ?? null });
        get().notify(msg, 'error');
        return { ok: false, error: msg };
      }
      const snap = createSnapshot(project, 'Imported JSON');
      await saveStoredSnapshot(snap);
      const listRes = await listStoredProjects();
      const snapsRes = await listStoredSnapshots(project.id);
      set({
        projects: listRes.data.length > 0 ? listRes.data : [project],
        history: createHistoryState(project),
        snapshots: snapsRes.data,
        selectedPageId: project.pages[0]?.id || 'page_1',
        selectedComponentId: null,
        dirty: false,
        lastSavedAt: project.updatedAt,
        storageError: null,
      });
      get().notify(
        warnings.length ? `Imported "${project.name}" (${warnings[0]})` : `Imported "${project.name}"`,
        'success',
      );
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid project JSON file.';
      get().notify(msg, 'error');
      return { ok: false, error: msg };
    }
  },

  exportProjectJson: () => generatorExportProjectJson(sanitizeProjectForExport(get().history.present)),
  exportCommandTxt: () => generatorExportCommandTxt(sanitizeProjectForExport(get().history.present)),
  exportSourceZip: () => generatorGenerateSourceZip(sanitizeProjectForExport(get().history.present)),
  exportFullStackZip: () => generatorGenerateFullStackZip(sanitizeProjectForExport(get().history.present)),

  undo: () => {
    let changed = false;
    set((state) => {
      const nextHist = undoHistory(state.history);
      if (nextHist === state.history) return state;
      changed = true;
      const activePageValid = nextHist.present.pages.some((p) => p.id === state.selectedPageId);
      return {
        history: nextHist,
        selectedPageId: activePageValid ? state.selectedPageId : nextHist.present.pages[0]?.id || 'page_1',
        selectedComponentId: null,
        dirty: true,
      };
    });
    if (changed) scheduleAutosave(get);
  },

  redo: () => {
    let changed = false;
    set((state) => {
      const nextHist = redoHistory(state.history);
      if (nextHist === state.history) return state;
      changed = true;
      const activePageValid = nextHist.present.pages.some((p) => p.id === state.selectedPageId);
      return {
        history: nextHist,
        selectedPageId: activePageValid ? state.selectedPageId : nextHist.present.pages[0]?.id || 'page_1',
        selectedComponentId: null,
        dirty: true,
      };
    });
    if (changed) scheduleAutosave(get);
  },

  dispatchCommands: (commands) => {
    if (commands.length === 0) return { ok: true, errors: [] };
    const current = get().history.present;
    const res = applyCommands(current, commands, defaultRegistry as any);
    if (!res.ok) {
      const msgs = res.errors.map((e) => e.message);
      get().notify(msgs[0] || 'Command validation failed (rolled back).', 'error');
      return { ok: false, errors: msgs };
    }

    const nextProject = res.project;
    const activePageExists = nextProject.pages.some((p) => p.id === get().selectedPageId);
    const resolvedPageId = activePageExists
      ? get().selectedPageId
      : nextProject.pages[0]?.id || 'page_1';
    let nextSelectedComp = get().selectedComponentId;
    const addedCmd = [...res.appliedCommands].reverse().find((c) => c.operation === 'ADD_TEMPLATE');
    if (addedCmd && addedCmd.operation === 'ADD_TEMPLATE') {
      // Find newly added component id if present on the active page
      const page = nextProject.pages.find(
        (p) => p.id === addedCmd.page || p.name.toLowerCase() === addedCmd.page.toLowerCase(),
      );
      if (page && page.id === resolvedPageId) {
        if (addedCmd.componentId && page.components[addedCmd.componentId]) {
          nextSelectedComp = addedCmd.componentId;
        } else {
          const oldPage = current.pages.find((p) => p.id === page.id);
          const oldKeys = new Set(Object.keys(oldPage?.components || {}));
          const createdIds = Object.keys(page.components).filter((k) => !oldKeys.has(k));
          const createdId = createdIds[createdIds.length - 1];
          if (createdId) nextSelectedComp = createdId;
        }
      }
    }

    const selection = reconcileSelection(nextProject, resolvedPageId, nextSelectedComp);

    set((state) => ({
      history: pushHistory(state.history, nextProject),
      selectedPageId: selection.selectedPageId,
      selectedComponentId: selection.selectedComponentId,
      dirty: true,
    }));
    scheduleAutosave(get);
    return { ok: true, errors: [] };
  },

  addComponent: (templateId, options) => {
    const beforeProject = get().history.present;
    const targetPageRef = options?.pageId ?? get().selectedPageId;
    const beforePage = beforeProject.pages.find(
      (p) => p.id === targetPageRef || p.name.toLowerCase() === targetPageRef.toLowerCase(),
    );
    const beforeIds = new Set(Object.keys(beforePage?.components || {}));

    const res = get().dispatchCommands([
      {
        operation: 'ADD_TEMPLATE',
        templateId,
        page: targetPageRef,
        parentId: options?.parentId,
        componentId: options?.componentId,
        index: options?.index,
        props: options?.props,
      },
    ]);
    if (!res.ok) return { ok: false, errors: res.errors };

    const afterPage = get().history.present.pages.find(
      (p) => p.id === targetPageRef || p.name.toLowerCase() === targetPageRef.toLowerCase(),
    );
    const createdId =
      (options?.componentId && afterPage?.components[options.componentId]
        ? options.componentId
        : undefined) ?? Object.keys(afterPage?.components || {}).find((id) => !beforeIds.has(id));
    return { ok: true, componentId: createdId, errors: [] };
  },

  updateComponentProps: (componentId, props) => {
    const entries = Object.entries(props);
    if (entries.length === 0) return { ok: true, errors: [] };
    const commands: Command[] = entries.map(([property, value]) => ({
      operation: 'UPDATE_PROPERTY',
      componentId,
      property,
      value,
    }));
    return get().dispatchCommands(commands);
  },

  removeComponent: (componentId) =>
    get().dispatchCommands([{ operation: 'REMOVE_TEMPLATE', componentId }]),

  runProjectAudit: async (input) => {
    if (get().auditSession?.status === 'running') return;
    const base = get().history.present;
    set({ auditSession: { status: 'running', base } });

    try {
      const response = await fetch('/api/ai/audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...input, project: stripSecrets(base) }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(body?.error || 'Could not run the audit. Check that the Studio API server is running.');
      }

      const report = ProjectAuditResultSchema.parse(body);
      set({ auditSession: { status: 'complete', base, report } });
      if (report.status !== 'verified') get().notify(`${base.name}: ${report.error}`, 'error');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'The project audit failed.';
      set({ auditSession: { status: 'error', base, message } });
      get().notify(`${base.name}: ${message}`, 'error');
    }
  },

  applyVerifiedAudit: async () => {
    const { auditSession, history, selectedPageId, selectedComponentId } = get();
    if (auditSession?.status !== 'complete' || auditSession.report.status !== 'verified' || auditSession.applied) return;
    const candidate = auditSession.report.candidate;
    if (!candidate || candidate.id !== history.present.id || auditSession.base !== history.present) {
      get().notify('The project changed after verification. Run the audit again.', 'error');
      return;
    }

    const selectedPage = candidate.pages.find(page => page.id === selectedPageId) ?? candidate.pages[0];
    set({
      auditSession: { ...auditSession, applied: true },
      history: pushHistory(history, candidate),
      selectedPageId: selectedPage?.id ?? '',
      selectedComponentId: selectedComponentId && selectedPage?.components[selectedComponentId] ? selectedComponentId : null,
      dirty: true,
    });
    const saveRes = await get().saveNow();
    if (saveRes.ok) {
      get().notify('Applied and saved the tested project changes.', 'success');
    } else {
      get().notify('Local save failed after applying the tested changes. Use Save to try again.', 'error');
    }
  },

  applyCommandScript: (script) => {
    const parsed = parseCommandScript(script);
    if (!parsed.valid) {
      const msgs = parsed.errors.map((e) => `Line ${e.line}: ${e.message}`);
      get().notify(msgs[0] || 'Command syntax error.', 'error');
      return { ok: false, errors: msgs };
    }
    // Start from an empty project if CREATE_APP is the first operation, otherwise mutate current
    const hasCreateApp = parsed.commands[0]?.operation === 'CREATE_APP';
    const base = hasCreateApp
      ? createEmptyProject({ id: get().history.present.id, name: get().history.present.name })
      : get().history.present;

    const res = applyCommands(base, parsed.commands, defaultRegistry as any);
    if (!res.ok) {
      const msgs = res.errors.map((e) => e.message);
      get().notify(msgs[0] || 'Execution rolled back.', 'error');
      return { ok: false, errors: msgs };
    }

    set((state) => ({
      history: pushHistory(state.history, res.project),
      selectedPageId: res.project.pages[0]?.id || 'page_1',
      selectedComponentId: null,
      dirty: true,
    }));
    scheduleAutosave(get);
    get().notify(`Applied ${res.appliedCommands.length} command(s).`, 'success');
    return { ok: true, errors: [] };
  },

  commitProjectUpdate: (mutator) => {
    const draft = deepClone(get().history.present);
    mutator(draft);
    draft.updatedAt = new Date().toISOString();
    let changed = false;
    set((state) => {
      const nextHistory = pushHistory(state.history, draft);
      if (nextHistory === state.history) return state;
      changed = true;
      const selection = reconcileSelection(draft, state.selectedPageId, state.selectedComponentId);
      return {
        history: nextHistory,
        selectedPageId: selection.selectedPageId,
        selectedComponentId: selection.selectedComponentId,
        dirty: true,
      };
    });
    if (changed) scheduleAutosave(get);
  },

  selectPage: (pageId) => {
    const exists = get().history.present.pages.some((p) => p.id === pageId);
    if (!exists) return;
    set({ selectedPageId: pageId, selectedComponentId: null });
  },
  setActivePage: (pageId) => get().selectPage(pageId),
  selectComponent: (componentId) => set({ selectedComponentId: componentId }),
  setEditorMode: (editorMode) => set({ editorMode }),
  setViewport: (viewport) => set({ viewport }),
  setAiPanelOpen: (aiPanelOpen) => set({ aiPanelOpen }),
  setMobileSheet: (mobileSheet) => set({ mobileSheet }),

  addAsset: (asset) => {
    get().commitProjectUpdate((draft) => {
      draft.assets.push(asset);
    });
    get().notify(`Added asset "${asset.name}"`, 'success');
  },

  removeAsset: (assetId) => {
    get().commitProjectUpdate((draft) => {
      draft.assets = draft.assets.filter((a) => a.id !== assetId);
    });
  },
}));
