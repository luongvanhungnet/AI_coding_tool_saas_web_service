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
  deleteStoredProject,
  getLastProjectId,
  listStoredProjects,
  listStoredSnapshots,
  loadStoredProject,
  saveStoredProject,
  saveStoredSnapshot,
} from '../storage/indexedDb';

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

  init: () => Promise<void>;
  notify: (text: string, type?: 'info' | 'success' | 'error') => void;
  clearNotice: () => void;

  createProject: (templateId: string | 'blank', name?: string) => Promise<void>;
  openProject: (id: string) => Promise<void>;
  renameProject: (name: string) => void;
  duplicateCurrentProject: () => Promise<void>;
  deleteCurrentProject: () => Promise<void>;
  saveNow: (snapshotLabel?: string) => Promise<void>;
  restoreSnapshot: (snapshotId: string) => Promise<void>;
  importProjectJson: (rawJson: string) => Promise<{ ok: boolean; error?: string }>;

  undo: () => void;
  redo: () => void;

  dispatchCommands: (commands: Command[]) => { ok: boolean; errors: string[] };
  applyCommandScript: (script: string) => { ok: boolean; errors: string[] };
  commitProjectUpdate: (mutator: (draft: Project) => void) => void;

  selectPage: (pageId: string) => void;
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

  init: async () => {
    if (get().initialized) return;
    try {
      let stored = await listStoredProjects();
      if (stored.length === 0) {
        const starter = createProjectFromCompleteTemplate('project.expense_manager');
        await saveStoredProject(starter);
        const snap = createSnapshot(starter, 'Initial starter project');
        await saveStoredSnapshot(snap);
        stored = [starter];
      }

      const lastId = getLastProjectId();
      const active = (lastId ? stored.find((p) => p.id === lastId) : undefined) ?? stored[0];
      const snaps = await listStoredSnapshots(active.id);
      set({
        initialized: true,
        projects: stored,
        history: createHistoryState(active),
        snapshots: snaps,
        selectedPageId: active.pages[0]?.id || 'page_1',
        selectedComponentId: null,
        dirty: false,
        lastSavedAt: active.updatedAt,
      });
    } catch {
      set({ initialized: true });
    }
  },

  createProject: async (templateId, name) => {
    const cleanName = name?.trim();
    const project =
      templateId === 'blank'
        ? createEmptyProject({ name: cleanName || 'New Business App' })
        : createProjectFromCompleteTemplate(templateId, cleanName);

    await saveStoredProject(project);
    const snap = createSnapshot(project, 'Project created');
    await saveStoredSnapshot(snap);
    const projects = await listStoredProjects();

    set({
      projects,
      history: createHistoryState(project),
      snapshots: [snap],
      selectedPageId: project.pages[0]?.id || 'page_1',
      selectedComponentId: null,
      dirty: false,
      lastSavedAt: project.updatedAt,
    });
    get().notify(`Created project "${project.name}"`, 'success');
  },

  openProject: async (id) => {
    const loaded = await loadStoredProject(id);
    if (!loaded) return;
    const snaps = await listStoredSnapshots(loaded.id);
    set({
      history: createHistoryState(loaded),
      snapshots: snaps,
      selectedPageId: loaded.pages[0]?.id || 'page_1',
      selectedComponentId: null,
      dirty: false,
      lastSavedAt: loaded.updatedAt,
    });
    get().notify(`Opened "${loaded.name}"`, 'info');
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
    const current = deepClone(get().history.present);
    const now = new Date().toISOString();
    current.id = `${current.id}-copy-${Math.random().toString(36).slice(2, 6)}`;
    current.name = `${current.name} (Copy)`;
    current.createdAt = now;
    current.updatedAt = now;
    await saveStoredProject(current);
    const snap = createSnapshot(current, 'Duplicated project');
    await saveStoredSnapshot(snap);
    const projects = await listStoredProjects();
    set({
      projects,
      history: createHistoryState(current),
      snapshots: [snap],
      selectedPageId: current.pages[0]?.id || 'page_1',
      selectedComponentId: null,
      dirty: false,
      lastSavedAt: now,
    });
    get().notify(`Duplicated as "${current.name}"`, 'success');
  },

  deleteCurrentProject: async () => {
    const current = get().history.present;
    const remaining = get().projects.filter((p) => p.id !== current.id);
    await deleteStoredProject(current.id);

    let next: Project;
    if (remaining.length > 0) {
      next = remaining[0];
    } else {
      next = createProjectFromCompleteTemplate('project.expense_manager');
      await saveStoredProject(next);
    }
    const projects = await listStoredProjects();
    const snaps = await listStoredSnapshots(next.id);
    set({
      projects,
      history: createHistoryState(next),
      snapshots: snaps,
      selectedPageId: next.pages[0]?.id || 'page_1',
      selectedComponentId: null,
      dirty: false,
    });
    get().notify(`Deleted "${current.name}"`, 'info');
  },

  saveNow: async (snapshotLabel) => {
    const current = stripSecrets(get().history.present);
    current.updatedAt = new Date().toISOString();
    await saveStoredProject(current);
    let snapshots = get().snapshots;
    if (snapshotLabel) {
      const snap = createSnapshot(current, snapshotLabel);
      await saveStoredSnapshot(snap);
      snapshots = await listStoredSnapshots(current.id);
    }
    const projects = await listStoredProjects();
    set({
      projects,
      snapshots,
      dirty: false,
      lastSavedAt: current.updatedAt,
    });
    if (snapshotLabel) {
      get().notify(`Saved snapshot "${snapshotLabel}"`, 'success');
    }
  },

  restoreSnapshot: async (snapshotId) => {
    const snap = get().snapshots.find((s) => s.id === snapshotId);
    if (!snap) return;
    const restored = deepClone(snap.project);
    restored.updatedAt = new Date().toISOString();
    set((state) => ({
      history: pushHistory(state.history, restored),
      selectedPageId: restored.pages[0]?.id || 'page_1',
      selectedComponentId: null,
      dirty: true,
    }));
    await saveStoredProject(restored);
    const projects = await listStoredProjects();
    set({ projects, dirty: false, lastSavedAt: restored.updatedAt });
    get().notify(`Restored snapshot "${snap.label}"`, 'success');
  },

  importProjectJson: async (rawJson) => {
    try {
      const parsed = JSON.parse(rawJson);
      const { project, warnings } = migrateProject(parsed);
      await saveStoredProject(project);
      const snap = createSnapshot(project, 'Imported JSON');
      await saveStoredSnapshot(snap);
      const projects = await listStoredProjects();
      const snaps = await listStoredSnapshots(project.id);
      set({
        projects,
        history: createHistoryState(project),
        snapshots: snaps,
        selectedPageId: project.pages[0]?.id || 'page_1',
        selectedComponentId: null,
        dirty: false,
        lastSavedAt: project.updatedAt,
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

  undo: () => {
    set((state) => {
      const nextHist = undoHistory(state.history);
      if (nextHist === state.history) return state;
      const activePageValid = nextHist.present.pages.some((p) => p.id === state.selectedPageId);
      return {
        history: nextHist,
        selectedPageId: activePageValid ? state.selectedPageId : nextHist.present.pages[0]?.id || 'page_1',
        selectedComponentId: null,
        dirty: true,
      };
    });
    scheduleAutosave(get);
  },

  redo: () => {
    set((state) => {
      const nextHist = redoHistory(state.history);
      if (nextHist === state.history) return state;
      const activePageValid = nextHist.present.pages.some((p) => p.id === state.selectedPageId);
      return {
        history: nextHist,
        selectedPageId: activePageValid ? state.selectedPageId : nextHist.present.pages[0]?.id || 'page_1',
        selectedComponentId: null,
        dirty: true,
      };
    });
    scheduleAutosave(get);
  },

  dispatchCommands: (commands) => {
    const current = get().history.present;
    const res = applyCommands(current, commands, defaultRegistry as any);
    if (!res.ok) {
      const msgs = res.errors.map((e) => e.message);
      get().notify(msgs[0] || 'Command validation failed (rolled back).', 'error');
      return { ok: false, errors: msgs };
    }

    const nextProject = res.project;
    const activePageExists = nextProject.pages.some((p) => p.id === get().selectedPageId);
    let nextSelectedComp = get().selectedComponentId;
    const addedCmd = [...res.appliedCommands].reverse().find((c) => c.operation === 'ADD_TEMPLATE');
    if (addedCmd && addedCmd.operation === 'ADD_TEMPLATE') {
      // Find newly added component id if present
      const page = nextProject.pages.find(
        (p) => p.id === addedCmd.page || p.name.toLowerCase() === addedCmd.page.toLowerCase(),
      );
      if (page) {
        if (addedCmd.componentId && page.components[addedCmd.componentId]) {
          nextSelectedComp = addedCmd.componentId;
        } else {
          const oldPage = current.pages.find((p) => p.id === page.id);
          const oldKeys = new Set(Object.keys(oldPage?.components || {}));
          const createdId = Object.keys(page.components).find((k) => !oldKeys.has(k));
          if (createdId) nextSelectedComp = createdId;
        }
      }
    }

    set((state) => ({
      history: pushHistory(state.history, nextProject),
      selectedPageId: activePageExists ? state.selectedPageId : nextProject.pages[0]?.id || 'page_1',
      selectedComponentId: nextSelectedComp,
      dirty: true,
    }));
    scheduleAutosave(get);
    return { ok: true, errors: [] };
  },

  runProjectAudit: async (input) => {
    if (get().auditSession?.status === 'running') return;
    const base = get().history.present;
    set({ auditSession: { status: 'running', base } });

    try {
      const response = await fetch('/api/ai/audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...input, project: base }),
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
    try {
      await get().saveNow();
      get().notify('Applied and saved the tested project changes.', 'success');
    } catch {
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
    set((state) => ({
      history: pushHistory(state.history, draft),
      dirty: true,
    }));
    scheduleAutosave(get);
  },

  selectPage: (pageId) => set({ selectedPageId: pageId, selectedComponentId: null }),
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
