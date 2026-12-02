import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, createHistoryState, type Project } from '@templateforge/core';
import { createProjectFromCompleteTemplate } from '@templateforge/templates';
import {
  createStudioStorage,
  resetStudioStorage,
  setStudioStorage,
  STORE_PROJECTS,
  STORE_SNAPSHOTS,
  type StudioDbDriver,
} from '../src/storage/indexedDb';
import { useStudioStore } from '../src/store/useStudioStore';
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
}

class InMemoryStudioDbDriver implements StudioDbDriver {
  readonly projects = new Map<string, unknown>();
  readonly snapshots = new Map<string, unknown>();

  async getAll(store: typeof STORE_PROJECTS | typeof STORE_SNAPSHOTS): Promise<unknown[]> {
    const target = store === STORE_PROJECTS ? this.projects : this.snapshots;
    return Array.from(target.values());
  }

  async get(store: typeof STORE_PROJECTS | typeof STORE_SNAPSHOTS, key: string): Promise<unknown> {
    const target = store === STORE_PROJECTS ? this.projects : this.snapshots;
    return target.get(key);
  }

  async put(store: typeof STORE_PROJECTS | typeof STORE_SNAPSHOTS, value: unknown): Promise<void> {
    const id = String((value as { id?: string })?.id ?? '');
    const target = store === STORE_PROJECTS ? this.projects : this.snapshots;
    target.set(id, structuredClone(value));
  }

  async delete(store: typeof STORE_PROJECTS | typeof STORE_SNAPSHOTS, key: string): Promise<void> {
    const target = store === STORE_PROJECTS ? this.projects : this.snapshots;
    target.delete(key);
  }

  async getAllSnapshotsByProject(projectId: string): Promise<unknown[]> {
    return Array.from(this.snapshots.values()).filter(
      (item) => item && typeof item === 'object' && (item as { projectId?: unknown }).projectId === projectId,
    );
  }
}

function seedStore(project: Project) {
  useStudioStore.setState({
    initialized: true,
    auditSession: null,
    projects: [project],
    history: createHistoryState(project),
    snapshots: [],
    selectedPageId: project.pages[0].id,
    selectedComponentId: null,
    editorMode: 'design',
    viewport: 'desktop',
    aiPanelOpen: false,
    mobileSheet: 'none',
    dirty: false,
    lastSavedAt: project.updatedAt,
    notice: null,
    storageError: null,
    storageIssues: [],
  });
}

describe('apps/studio useStudioStore undo/redo, selection reset, commands & dirty-state', () => {
  let driver: InMemoryStudioDbDriver;
  let localStorageMock: MemoryLocalStorage;

  beforeEach(() => {
    driver = new InMemoryStudioDbDriver();
    localStorageMock = new MemoryLocalStorage();
    setStudioStorage(createStudioStorage({ driver, localStorage: localStorageMock }));
    const baseProject = createEmptyProject({ id: 'proj_store_test', name: 'Store Test App' });
    seedStore(baseProject);
  });

  afterEach(() => {
    resetStudioStorage();
  });

  it('supports addComponent, updateComponentProps, and removeComponent with dirty-state and history tracking', () => {
    const store = useStudioStore.getState();
    expect(store.dirty).toBe(false);
    expect(store.history.past).toHaveLength(0);

    const added = useStudioStore.getState().addComponent('business.summary_card', {
      componentId: 'kpi_revenue',
      props: { title: 'Gross Revenue', aggregation: 'sum' },
    });
    expect(added.ok).toBe(true);
    expect(added.componentId).toBe('kpi_revenue');

    let state = useStudioStore.getState();
    const page0 = state.history.present.pages[0];
    expect(page0.components['kpi_revenue']).toBeDefined();
    expect(page0.components['kpi_revenue'].props.title).toBe('Gross Revenue');
    expect(state.selectedComponentId).toBe('kpi_revenue');
    expect(state.dirty).toBe(true);
    expect(state.history.past).toHaveLength(1);

    const updated = useStudioStore.getState().updateComponentProps('kpi_revenue', {
      title: 'Net Revenue',
      aggregation: 'avg',
      format: 'integer',
    });
    expect(updated.ok).toBe(true);

    state = useStudioStore.getState();
    const updatedComp = state.history.present.pages[0].components['kpi_revenue'];
    expect(updatedComp.props.title).toBe('Net Revenue');
    expect(updatedComp.props.aggregation).toBe('avg');
    expect(updatedComp.props.format).toBe('integer');
    expect(state.selectedComponentId).toBe('kpi_revenue');
    expect(state.history.past).toHaveLength(2);

    const removed = useStudioStore.getState().removeComponent('kpi_revenue');
    expect(removed.ok).toBe(true);

    state = useStudioStore.getState();
    expect(state.history.present.pages[0].components['kpi_revenue']).toBeUndefined();
    expect(state.selectedComponentId).toBeNull();
    expect(state.dirty).toBe(true);
    expect(state.history.past).toHaveLength(3);
  });

  it('rolls back invalid addComponent and updateComponentProps without polluting history or dirty state', () => {
    const badAdd = useStudioStore.getState().addComponent('nonexistent.widget');
    expect(badAdd.ok).toBe(false);
    expect(badAdd.errors.length).toBeGreaterThan(0);

    let state = useStudioStore.getState();
    expect(state.dirty).toBe(false);
    expect(state.history.past).toHaveLength(0);
    expect(state.selectedComponentId).toBeNull();

    const badUpdate = useStudioStore.getState().updateComponentProps('missing_comp', {
      title: 'Nope',
    });
    expect(badUpdate.ok).toBe(false);
    expect(badUpdate.errors.length).toBeGreaterThan(0);

    state = useStudioStore.getState();
    expect(state.dirty).toBe(false);
    expect(state.history.past).toHaveLength(0);
  });

  it('clears selectedComponentId when deleting the selected component via dispatchCommands, subtree delete, page delete, or commitProjectUpdate', () => {
    // 1. Add container + child + sibling
    const cRes = useStudioStore.getState().addComponent('layout.container', {
      componentId: 'box_1',
    });
    expect(cRes.ok).toBe(true);

    const childRes = useStudioStore.getState().addComponent('business.summary_card', {
      componentId: 'child_card',
      parentId: 'box_1',
    });
    expect(childRes.ok).toBe(true);

    const siblingRes = useStudioStore.getState().addComponent('business.summary_card', {
      componentId: 'sibling_card',
    });
    expect(siblingRes.ok).toBe(true);
    expect(useStudioStore.getState().selectedComponentId).toBe('sibling_card');

    // 2. Deleting a DIFFERENT component preserves selectedComponentId
    const extraRes = useStudioStore.getState().addComponent('business.summary_card', {
      componentId: 'temp_card',
    });
    expect(extraRes.ok).toBe(true);
    useStudioStore.getState().selectComponent('sibling_card');
    expect(useStudioStore.getState().selectedComponentId).toBe('sibling_card');

    const removeOther = useStudioStore.getState().dispatchCommands([
      { operation: 'REMOVE_TEMPLATE', componentId: 'temp_card' },
    ]);
    expect(removeOther.ok).toBe(true);
    expect(useStudioStore.getState().selectedComponentId).toBe('sibling_card');

    // 3. Deleting the selected component directly via dispatchCommands clears selectedComponentId
    const removeSelected = useStudioStore.getState().dispatchCommands([
      { operation: 'REMOVE_TEMPLATE', componentId: 'sibling_card' },
    ]);
    expect(removeSelected.ok).toBe(true);
    expect(useStudioStore.getState().selectedComponentId).toBeNull();

    // 4. Selecting child inside container, then deleting parent container clears dangling child selection
    useStudioStore.getState().selectComponent('child_card');
    expect(useStudioStore.getState().selectedComponentId).toBe('child_card');
    const removeContainer = useStudioStore.getState().removeComponent('box_1');
    expect(removeContainer.ok).toBe(true);
    expect(useStudioStore.getState().history.present.pages[0].components['child_card']).toBeUndefined();
    expect(useStudioStore.getState().selectedComponentId).toBeNull();

    // 5. Deleting active page with a selected component falls back selectedPageId and clears selectedComponentId
    const addPageRes = useStudioStore.getState().dispatchCommands([
      { operation: 'ADD_PAGE', name: 'Analytics', pageId: 'page_analytics' },
    ]);
    expect(addPageRes.ok).toBe(true);
    useStudioStore.getState().setActivePage('page_analytics');
    const addOnSecond = useStudioStore.getState().addComponent('business.summary_card', {
      componentId: 'analytics_card',
    });
    expect(addOnSecond.ok).toBe(true);
    expect(useStudioStore.getState().selectedComponentId).toBe('analytics_card');

    const removePageRes = useStudioStore.getState().dispatchCommands([
      { operation: 'REMOVE_PAGE', page: 'page_analytics' },
    ]);
    expect(removePageRes.ok).toBe(true);
    expect(useStudioStore.getState().selectedPageId).toBe(
      useStudioStore.getState().history.present.pages[0].id,
    );
    expect(useStudioStore.getState().selectedComponentId).toBeNull();

    // 6. Removing selected component via commitProjectUpdate also clears selectedComponentId
    const addedForCommit = useStudioStore.getState().addComponent('business.summary_card', {
      componentId: 'commit_card',
    });
    expect(addedForCommit.ok).toBe(true);
    expect(useStudioStore.getState().selectedComponentId).toBe('commit_card');

    useStudioStore.getState().commitProjectUpdate((draft) => {
      const p = draft.pages[0];
      delete p.components['commit_card'];
      p.rootComponentIds = p.rootComponentIds.filter((id) => id !== 'commit_card');
    });
    expect(useStudioStore.getState().selectedComponentId).toBeNull();
  });

  it('clears selectedComponentId on setActivePage / selectPage without marking dirty and guards unknown pages', () => {
    const addPage = useStudioStore.getState().dispatchCommands([
      { operation: 'ADD_PAGE', name: 'Reports', pageId: 'page_reports' },
    ]);
    expect(addPage.ok).toBe(true);

    const addComp = useStudioStore.getState().addComponent('business.summary_card', {
      componentId: 'home_kpi',
    });
    expect(addComp.ok).toBe(true);
    expect(useStudioStore.getState().selectedComponentId).toBe('home_kpi');

    // Clear dirty flag to verify page switching alone does not mark project dirty
    useStudioStore.setState({ dirty: false });

    const originalPageId = useStudioStore.getState().selectedPageId;
    useStudioStore.getState().setActivePage('page_reports');
    expect(useStudioStore.getState().selectedPageId).toBe('page_reports');
    expect(useStudioStore.getState().selectedComponentId).toBeNull();
    expect(useStudioStore.getState().dirty).toBe(false);

    // Invalid page ID should be ignored instead of leaving a dangling selectedPageId
    useStudioStore.getState().setActivePage('page_does_not_exist');
    expect(useStudioStore.getState().selectedPageId).toBe('page_reports');

    // selectPage back to original page clears any newly selected component on Reports
    const addReportComp = useStudioStore.getState().addComponent('business.summary_card', {
      componentId: 'report_kpi',
    });
    expect(addReportComp.ok).toBe(true);
    expect(useStudioStore.getState().selectedComponentId).toBe('report_kpi');

    useStudioStore.getState().selectPage(originalPageId);
    expect(useStudioStore.getState().selectedPageId).toBe(originalPageId);
    expect(useStudioStore.getState().selectedComponentId).toBeNull();
  });

  it('handles undo/redo stacks, dirty-state transitions, future truncation, and page fallback cleanly', async () => {
    // Empty stacks are safe no-ops and keep dirty === false
    useStudioStore.getState().undo();
    useStudioStore.getState().redo();
    expect(useStudioStore.getState().dirty).toBe(false);
    expect(useStudioStore.getState().history.past).toHaveLength(0);
    expect(useStudioStore.getState().history.future).toHaveLength(0);

    // Step 1: add component
    expect(
      useStudioStore.getState().addComponent('business.summary_card', {
        componentId: 'kpi_1',
        props: { title: 'V1' },
      }).ok,
    ).toBe(true);
    // Step 2: update props
    expect(
      useStudioStore.getState().updateComponentProps('kpi_1', { title: 'V2' }).ok,
    ).toBe(true);
    // Step 3: remove component
    expect(useStudioStore.getState().removeComponent('kpi_1').ok).toBe(true);

    expect(useStudioStore.getState().history.past).toHaveLength(3);
    expect(useStudioStore.getState().history.present.pages[0].components['kpi_1']).toBeUndefined();

    // Save resets dirty to false
    const saveRes = await useStudioStore.getState().saveNow();
    expect(saveRes.ok).toBe(true);
    expect(useStudioStore.getState().dirty).toBe(false);

    // Undo Step 3 -> restores kpi_1 (V2), marks dirty true, clears selection
    useStudioStore.getState().undo();
    let state = useStudioStore.getState();
    expect(state.dirty).toBe(true);
    expect(state.selectedComponentId).toBeNull();
    expect(state.history.present.pages[0].components['kpi_1']?.props.title).toBe('V2');
    expect(state.history.past).toHaveLength(2);
    expect(state.history.future).toHaveLength(1);

    // Undo Step 2 -> reverts title to V1
    useStudioStore.getState().undo();
    state = useStudioStore.getState();
    expect(state.history.present.pages[0].components['kpi_1']?.props.title).toBe('V1');
    expect(state.history.past).toHaveLength(1);
    expect(state.history.future).toHaveLength(2);

    // Undo Step 1 -> removes kpi_1 completely
    useStudioStore.getState().undo();
    state = useStudioStore.getState();
    expect(state.history.present.pages[0].components['kpi_1']).toBeUndefined();
    expect(state.history.past).toHaveLength(0);
    expect(state.history.future).toHaveLength(3);

    // Redo twice -> kpi_1 back at V2
    useStudioStore.getState().redo();
    expect(useStudioStore.getState().history.present.pages[0].components['kpi_1']?.props.title).toBe('V1');
    useStudioStore.getState().redo();
    expect(useStudioStore.getState().history.present.pages[0].components['kpi_1']?.props.title).toBe('V2');
    expect(useStudioStore.getState().history.future).toHaveLength(1);

    // New mutation truncates redo future branch
    expect(
      useStudioStore.getState().updateComponentProps('kpi_1', { title: 'V2-Branched' }).ok,
    ).toBe(true);
    expect(useStudioStore.getState().history.future).toHaveLength(0);
    expect(useStudioStore.getState().history.present.pages[0].components['kpi_1']?.props.title).toBe(
      'V2-Branched',
    );

    // Adding a page, switching to it, and undoing safely falls back selectedPageId to an existing page
    expect(
      useStudioStore.getState().dispatchCommands([
        { operation: 'ADD_PAGE', name: 'Transient', pageId: 'page_transient' },
      ]).ok,
    ).toBe(true);
    useStudioStore.getState().setActivePage('page_transient');
    expect(useStudioStore.getState().selectedPageId).toBe('page_transient');

    useStudioStore.getState().undo();
    expect(useStudioStore.getState().history.present.pages.some((p) => p.id === 'page_transient')).toBe(
      false,
    );
    expect(useStudioStore.getState().selectedPageId).toBe(
      useStudioStore.getState().history.present.pages[0].id,
    );
    expect(useStudioStore.getState().selectedComponentId).toBeNull();
  });

  it('integrates dispatchCommands and applyCommandScript cleanly with undo/redo and atomic rollback', () => {
    const basePageId = useStudioStore.getState().selectedPageId;
    const basePrimaryColor = useStudioStore.getState().history.present.theme.primaryColor;

    // Multi-command batch applies as a single history entry
    const batchRes = useStudioStore.getState().dispatchCommands([
      { operation: 'ADD_PAGE', name: 'Summary', pageId: 'page_summary' },
      {
        operation: 'ADD_TEMPLATE',
        templateId: 'business.summary_card',
        page: basePageId,
        componentId: 'batch_card',
        props: { title: 'Batch KPI' },
      },
      {
        operation: 'UPDATE_PROPERTY',
        componentId: 'batch_card',
        property: 'title',
        value: 'Batch KPI Updated',
      },
      { operation: 'SET_THEME', primaryColor: '#10B981' },
    ]);
    expect(batchRes.ok).toBe(true);
    expect(useStudioStore.getState().history.past).toHaveLength(1);
    expect(useStudioStore.getState().selectedComponentId).toBe('batch_card');
    expect(
      useStudioStore.getState().history.present.pages[0].components['batch_card']?.props.title,
    ).toBe('Batch KPI Updated');
    expect(useStudioStore.getState().history.present.theme.primaryColor).toBe('#10B981');

    // Undo reverts entire batch in one step
    useStudioStore.getState().undo();
    let state = useStudioStore.getState();
    expect(state.history.present.pages.some((p) => p.id === 'page_summary')).toBe(false);
    expect(state.history.present.pages[0].components['batch_card']).toBeUndefined();
    expect(state.history.present.theme.primaryColor).toBe(basePrimaryColor);

    // Redo restores entire batch
    useStudioStore.getState().redo();
    state = useStudioStore.getState();
    expect(state.history.present.pages.some((p) => p.id === 'page_summary')).toBe(true);
    expect(state.history.present.pages[0].components['batch_card']?.props.title).toBe(
      'Batch KPI Updated',
    );
    expect(state.history.present.theme.primaryColor).toBe('#10B981');

    // Partially invalid batch rolls back completely without touching history
    const pastLenBeforeFailure = useStudioStore.getState().history.past.length;
    const failedBatch = useStudioStore.getState().dispatchCommands([
      { operation: 'SET_THEME', primaryColor: '#EF4444' },
      { operation: 'REMOVE_TEMPLATE', componentId: 'does_not_exist' },
    ]);
    expect(failedBatch.ok).toBe(false);
    expect(useStudioStore.getState().history.past).toHaveLength(pastLenBeforeFailure);
    expect(useStudioStore.getState().history.present.theme.primaryColor).toBe('#10B981');

    // applyCommandScript integrates with undo/redo
    const script = [
      `ADD_TEMPLATE "business.summary_card" TO "${useStudioStore.getState().history.present.pages[0].name}" AS "script_card" WITH {"title":"From Script"}`,
      'SET_THEME primaryColor=#6366F1',
    ].join('\n');
    const scriptRes = useStudioStore.getState().applyCommandScript(script);
    expect(scriptRes.ok).toBe(true);
    expect(
      useStudioStore.getState().history.present.pages[0].components['script_card']?.props.title,
    ).toBe('From Script');
    expect(useStudioStore.getState().history.present.theme.primaryColor).toBe('#6366F1');
    expect(useStudioStore.getState().selectedComponentId).toBeNull();

    // Undo/redo script
    useStudioStore.getState().undo();
    expect(useStudioStore.getState().history.present.pages[0].components['script_card']).toBeUndefined();
    expect(useStudioStore.getState().history.present.theme.primaryColor).toBe('#10B981');

    useStudioStore.getState().redo();
    expect(
      useStudioStore.getState().history.present.pages[0].components['script_card']?.props.title,
    ).toBe('From Script');

    // Invalid script syntax does not alter history
    const pastBeforeBadScript = useStudioStore.getState().history.past.length;
    const badScript = useStudioStore.getState().applyCommandScript('TOTALLY_INVALID_CMD ???');
    expect(badScript.ok).toBe(false);
    expect(useStudioStore.getState().history.past).toHaveLength(pastBeforeBadScript);
  });

  it('handles auto-generated IDs, cross-page moves, add-then-remove batches, and empty no-op calls safely', () => {
    // Empty dispatchCommands and updateComponentProps are no-ops
    expect(useStudioStore.getState().dispatchCommands([])).toEqual({ ok: true, errors: [] });
    expect(useStudioStore.getState().updateComponentProps('any', {})).toEqual({ ok: true, errors: [] });
    expect(useStudioStore.getState().dirty).toBe(false);
    expect(useStudioStore.getState().history.past).toHaveLength(0);

    // Auto-generated componentId is returned and selected
    const autoAdded = useStudioStore.getState().addComponent('business.summary_card', {
      props: { title: 'Auto Card' },
    });
    expect(autoAdded.ok).toBe(true);
    expect(autoAdded.componentId).toBeTruthy();
    expect(useStudioStore.getState().selectedComponentId).toBe(autoAdded.componentId);

    // Adding a second page and moving the selected component across pages clears selection on old page
    expect(
      useStudioStore.getState().dispatchCommands([
        { operation: 'ADD_PAGE', name: 'Archive', pageId: 'page_archive' },
      ]).ok,
    ).toBe(true);
    expect(useStudioStore.getState().selectedComponentId).toBe(autoAdded.componentId);

    const moved = useStudioStore.getState().dispatchCommands([
      {
        operation: 'MOVE_TEMPLATE',
        componentId: autoAdded.componentId!,
        targetPage: 'page_archive',
      },
    ]);
    expect(moved.ok).toBe(true);
    expect(useStudioStore.getState().selectedComponentId).toBeNull();

    // Adding a component to a non-active page does not leave a dangling selection on active page
    const addedOtherPage = useStudioStore.getState().addComponent('business.summary_card', {
      pageId: 'page_archive',
      componentId: 'archive_card',
    });
    expect(addedOtherPage.ok).toBe(true);
    expect(addedOtherPage.componentId).toBe('archive_card');
    expect(useStudioStore.getState().selectedComponentId).toBeNull();

    // Batch that adds and then immediately removes the same component leaves selectedComponentId null
    const basePageId = useStudioStore.getState().selectedPageId;
    const addThenRemove = useStudioStore.getState().dispatchCommands([
      {
        operation: 'ADD_TEMPLATE',
        templateId: 'business.summary_card',
        page: basePageId,
        componentId: 'ephemeral_card',
      },
      { operation: 'REMOVE_TEMPLATE', componentId: 'ephemeral_card' },
    ]);
    expect(addThenRemove.ok).toBe(true);
    expect(useStudioStore.getState().selectedComponentId).toBeNull();
  });

  it('keeps operational store preview data (tf_preview_<projectId>) isolated from design-time undo/redo', async () => {
    const storeProject = createProjectFromCompleteTemplate(
      'project.ecommerce_store',
      'Undo Isolation Store',
    );
    seedStore(storeProject);

    const previewKey = previewNamespace(storeProject);
    expect(previewKey.startsWith(`tf_preview_${storeProject.id}_`)).toBe(true);

    const operationalState = JSON.stringify({
      cart: [{ productId: 'prod_1', qty: 3 }],
      orders: [{ id: 'ord_99', total: 1250000, status: 'paid' }],
    });
    localStorageMock.setItem(previewKey, operationalState);

    // Perform design-time mutations, undo, redo, page switches, and save
    expect(
      useStudioStore.getState().addComponent('business.summary_card', {
        componentId: 'promo_kpi',
        props: { title: 'Flash Revenue' },
      }).ok,
    ).toBe(true);
    expect(
      useStudioStore.getState().updateComponentProps('promo_kpi', { title: 'Updated Flash Revenue' })
        .ok,
    ).toBe(true);
    expect(useStudioStore.getState().removeComponent('promo_kpi').ok).toBe(true);

    useStudioStore.getState().undo();
    useStudioStore.getState().undo();
    useStudioStore.getState().redo();
    useStudioStore.getState().redo();

    if (storeProject.pages.length > 1) {
      useStudioStore.getState().setActivePage(storeProject.pages[1].id);
      useStudioStore.getState().setActivePage(storeProject.pages[0].id);
    }

    const saveRes = await useStudioStore.getState().saveNow('Post Undo/Redo');
    expect(saveRes.ok).toBe(true);

    // Preview namespace key and operational preview payload remain completely isolated and unchanged
    expect(previewNamespace(useStudioStore.getState().history.present)).toBe(previewKey);
    expect(localStorageMock.getItem(previewKey)).toBe(operationalState);
  });
});

it('validates seed imports before mutating the project', async () => {
  const { parseSeedImport } = await import('../src/components/DataManager');
  expect(parseSeedImport('[{"id":"one","title":"Sample"}]', 'json')).toEqual([{ id: 'one', title: 'Sample' }]);
  expect(parseSeedImport('id,title\none,"Sample, Inc."', 'csv')).toEqual([{ id: 'one', title: 'Sample, Inc.' }]);
  expect(() => parseSeedImport('{"id":"one"}', 'json')).toThrow(/array/);
  expect(() => parseSeedImport('[null]', 'json')).toThrow(/object/);
  expect(() => parseSeedImport('[{"__proto__":{}}]', 'json')).toThrow(/Forbidden prototype key/);
  expect(() => parseSeedImport('id,title\none', 'csv')).toThrow(/columns/);
  expect(() => parseSeedImport('id,title\none,"unterminated', 'csv')).toThrow(/quote/i);
  expect(() => parseSeedImport(' '.repeat(1024 * 1024 + 1), 'json')).toThrow(/1 MiB/);
});

it('formats command lint feedback with the source line and rule code', async () => {
  const { checkCommandScript } = await import('../src/components/CommandEditor');
  expect(checkCommandScript('UNKNOWN_COMMAND').errors).toEqual([
    expect.stringMatching(/^Line 1 \[DSL_SYNTAX_ERROR\]/),
  ]);
  const { createEmptyProject } = await import('@templateforge/core');
  const project = createEmptyProject();
  project.pages[0].components.existing = {
    id: 'existing', templateId: 'layout.header',
  } as typeof project.pages[0]['components'][string];
  expect(checkCommandScript('UPDATE_PROPERTY "existing" title "Updated"', project).errors).toEqual([]);

});
