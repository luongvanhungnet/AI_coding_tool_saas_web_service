import crypto from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  AI_SYSTEM_INSTRUCTION,
  ActionExecutionLimitError,
  AUTH_COMPANION_SENSITIVE_PROFILE_KEYS,
  constantTimeEqualBytes,
  constantTimeEqualHex,
  DEFAULT_ACTION_MAX_DEPTH,
  DEFAULT_ACTION_MAX_STEPS,
  DEFAULT_LOCAL_AUTH_SESSION_TTL_MS,
  hashPasswordPbkdf2,
  resolveAuthCompanionErrorField,
  sanitizeAuthUserProfile,
  TemplateRegistry,
  UnsafeExpressionError,
  verifyPasswordPbkdf2,
  applyCommands,
  assertSafeObject,
  buildAiUserPrompt,
  canRedoHistory,
  canUndoHistory,
  clearHistory,
  commandsToText,
  CommerceEngine,
  createEmptyProject,
  createHistoryState,
  DataEngine,
  DEFAULT_HISTORY_MAX_ENTRIES,
  DEFAULT_SAFE_OBJECT_MAX_DEPTH,
  evaluateCondition,
  executeActionSteps,
  formatCommandMarkdown,
  HistoryManager,
  interpolateTemplate,
  isSafeRelativePath,
  isSafeUrl,
  lintCommandScript,
  isValidAndroidPackageId,
  LocalAuthEngine,
  MemoryStorageAdapter,
  migrateProject,
  MIGRATION_STEPS,
  UnsupportedSchemaVersionError,
  parseCommandScript,
  parseCommandText,
  projectToCommandText,
  serializeProjectToCommands,
  pushHistory,
  redoHistory,
  retrieveRelevantTemplates,
  sanitizeCsvCell,
  stripSecrets,
  undoHistory,
  validateAiResponse,
  verifyTemplateLock,
} from '../src/index.js';
import type {
  TemplateDefinition,
  TemplateLockFile,
  RuntimeActionDispatcher,
} from '../src/index.js';

function createTestRegistry(): TemplateRegistry<string> {
  const registry = new TemplateRegistry<string>();
  const make = (id: string, name: string, category: any, props: any, aliases?: string[]): TemplateDefinition<string> => ({
    manifest: {
      id,
      name,
      category,
      description: `${name} template`,
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      aliases,
      isContainer: category === 'Layout',
      properties: props,
    },
    render: ({ instance }) => `${id}:${instance.id}`,
  });

  registry.registerMany([
    make('layout.sidebar', 'Sidebar', 'Layout', { title: { type: 'string', label: 'Title', default: 'Menu' } }, ['navigation.sidebar']),
    make('layout.card', 'Card', 'Layout', { title: { type: 'string', label: 'Title', default: 'Card' } }),
    make('ui.button', 'Button', 'UI', {
      label: { type: 'string', label: 'Label', default: 'Click me' },
      color: { type: 'color', label: 'Color', default: '#2563EB' },
    }),
    make('business.summary_card', 'Summary Card', 'Business', {
      title: { type: 'string', label: 'Title', default: 'Total' },
    }, ['dashboard.summary']),
    make('chart.pie', 'Pie Chart', 'Visualization', {
      title: { type: 'string', label: 'Title', default: 'Breakdown' },
    }),
    make('data.table', 'Data Table', 'Data', {
      title: { type: 'string', label: 'Title', default: 'Records' },
    }),
    make('data.crud_form', 'CRUD Form', 'Data', {
      submitLabel: { type: 'string', label: 'Submit Label', default: 'Save' },
    }, ['form.expense']),
  ]);
  return registry;
}

describe('packages/core — security & migration', () => {
  it('validates URLs, paths, package IDs, and strips secrets', () => {
    expect(isSafeUrl('https://example.com/a.png')).toBe(true);
    expect(isSafeUrl('data:image/png;base64,AAAA')).toBe(true);
    expect(isSafeUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeRelativePath('src/App.tsx')).toBe(true);
    expect(isSafeRelativePath('../../etc/passwd')).toBe(false);
    expect(isSafeRelativePath('C:\\Windows\\System32')).toBe(false);
    expect(isValidAndroidPackageId('com.acme.expense')).toBe(true);
    expect(isValidAndroidPackageId('invalidpkg')).toBe(false);
    expect(sanitizeCsvCell('=cmd|"/C calc"!A0')).toBe('"\'=cmd|""/C calc""!A0"');
    expect(sanitizeCsvCell(-42.5)).toBe('-42.5');

    const cleaned = stripSecrets({
      name: 'App',
      apiKey: 'secret-123',
      nested: { keystorePassword: 'pw', ok: true },
    });
    expect(cleaned).toEqual({ name: 'App', nested: { ok: true } });
  });

  it('migrates v0.9 project schemas and blocks prototype pollution', () => {
    const legacy = {
      schemaVersion: '0.9.0',
      id: 'leg-1',
      name: 'Legacy Expense',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      theme: 'dark',
      apiKey: 'should-strip',
      pages: [
        {
          id: 'p1',
          name: 'Home',
          slug: 'home',
          rootComponentIds: ['b1'],
          components: { b1: { templateId: 'ui.button', props: { label: 'Go' } } },
        },
      ],
    };
    const res = migrateProject(legacy);
    expect(res.project.schemaVersion).toBe('1.1.0');
    expect(res.project.theme.mode).toBe('dark');
    expect(res.warnings.length).toBe(1);
    expect((res.project as any).apiKey).toBeUndefined();

    const malicious = JSON.parse('{"__proto__": {"polluted": true}, "pages": [{"name":"X"}]}');
    expect(() => migrateProject(malicious)).toThrow(/Forbidden prototype key/);
  });
});

describe('packages/core — command parser, interpreter & rollback', () => {
  it('parses Section 6 DSL commands into structured commands and executes atomically', () => {
    const script = `
      CREATE_APP "Expense Manager"
      ADD_PAGE "Dashboard"
      ADD_PAGE "Expenses"
      ADD_TEMPLATE "navigation.sidebar" TO "Dashboard" AS "sidebar_1"
      ADD_TEMPLATE "dashboard.summary" TO "Dashboard" AS "sum_1"
      ADD_TEMPLATE "chart.pie" TO "Dashboard" AS "pie_1"
      ADD_TEMPLATE "data.table" TO "Expenses" AS "tbl_1"
      ADD_TEMPLATE "form.expense" TO "Expenses" AS "frm_1"
      ADD_TEMPLATE "ui.button" TO "Expenses" AS "button_001"
      UPDATE_PROPERTY "button_001" label "Save expense"
      SET_THEME "light"
      SET_PRIMARY_COLOR "#2563EB"
      SET_CURRENCY "VND"
      ENABLE "local_storage"
      ENABLE "export.csv"
    `;
    const parsed = parseCommandText(script);
    expect(parsed.valid).toBe(true);
    expect(parsed.errors).toHaveLength(0);

    const reg = createTestRegistry();
    const base = createEmptyProject();
    const exec = applyCommands(base, parsed.commands, reg);
    expect(exec.ok).toBe(true);
    expect(exec.rolledBack).toBe(false);
    expect(exec.project.name).toBe('Expense Manager');
    expect(exec.project.theme.currency).toBe('VND');
    expect(exec.project.theme.primaryColor).toBe('#2563EB');
    expect(exec.project.features).toContain('export.csv');
    const expPage = exec.project.pages.find((p) => p.name === 'Expenses')!;
    expect(expPage.components.button_001.props.label).toBe('Save expense');
    expect(expPage.components.frm_1.templateId).toBe('data.crud_form');

    const roundTrip = projectToCommandText(exec.project);
    expect(roundTrip).toContain('CREATE_APP "Expense Manager"');
    expect(roundTrip).toContain('SET_CURRENCY "VND"');
    expect(commandsToText(exec.appliedCommands)).toContain('UPDATE_PROPERTY "button_001" label "Save expense"');
  });

  it('rolls back entire transaction when an invalid template or property is encountered', () => {
    const reg = createTestRegistry();
    const base = createEmptyProject({ name: 'Safe App' });
    const exec = applyCommands(
      base,
      [
        { operation: 'ADD_PAGE', name: 'Temporary Page' },
        { operation: 'ADD_TEMPLATE', templateId: 'nonexistent.widget', page: 'Dashboard' },
      ],
      reg,
    );
    expect(exec.ok).toBe(false);
    expect(exec.rolledBack).toBe(true);
    expect(exec.project.pages.map((p) => p.name)).toEqual(['Dashboard']);
    expect(exec.errors[0].message).toContain('Unknown template');
  });

  it('rejects unsupported property edits cleanly', () => {
    const reg = createTestRegistry();
    const base = createEmptyProject();
    const step1 = applyCommands(
      base,
      [{ operation: 'ADD_TEMPLATE', templateId: 'ui.button', page: 'Dashboard', componentId: 'btn1' }],
      reg,
    );
    const step2 = applyCommands(
      step1.project,
      [{ operation: 'UPDATE_PROPERTY', componentId: 'btn1', property: 'inventedProp', value: 'x' }],
      reg,
    );
    expect(step2.ok).toBe(false);
    expect(step2.rolledBack).toBe(true);
    expect(step2.errors[0].message).toContain('Unsupported property');
  });
});

describe('packages/core — DataEngine, actions & undo/redo', () => {
  it('supports CRUD, validation, filtering, sorting, aggregations, CSV & backup/restore', () => {
    const engine = new DataEngine({
      namespace: 'test-expenses',
      storage: new MemoryStorageAdapter(),
      collections: [
        {
          id: 'expenses',
          name: 'Expenses',
          fields: [
            { name: 'id', label: 'ID', type: 'string' },
            { name: 'title', label: 'Title', type: 'string', required: true },
            { name: 'amount', label: 'Amount', type: 'number', required: true, min: 0.01 },
            { name: 'category', label: 'Category', type: 'select', options: ['Food', 'Transport', 'Utilities'] },
          ],
          seedData: [
            { id: 'e1', title: 'Coffee', amount: 5, category: 'Food' },
            { id: 'e2', title: 'Train', amount: 15, category: 'Transport' },
          ],
        },
      ],
    });

    expect(engine.aggregate('expenses', 'amount', 'sum')).toBe(20);
    expect(engine.aggregate('expenses', 'amount', 'avg')).toBe(10);

    const bad = engine.createRecord('expenses', { title: '', amount: -5, category: 'Food' });
    expect(bad.ok).toBe(false);

    const good = engine.createRecord('expenses', { title: 'Lunch', amount: 25, category: 'Food' });
    expect(good.ok).toBe(true);
    expect(engine.aggregate('expenses', 'amount', 'sum')).toBe(45);

    const grouped = engine.groupAggregate('expenses', 'category', 'amount', 'sum');
    expect(grouped.find((g) => g.label === 'Food')?.value).toBe(30);

    const filtered = engine.listRecords('expenses', { search: 'lunch', sortBy: 'amount', sortDir: 'desc' });
    expect(filtered).toHaveLength(1);
    expect(filtered[0].title).toBe('Lunch');

    const csv = engine.exportCsv('expenses');
    expect(csv).toContain('Coffee');
    const backup = engine.exportBackupJson();
    engine.resetToSeed();
    expect(engine.listRecords('expenses')).toHaveLength(2);
    expect(engine.restoreBackupJson(backup).ok).toBe(true);
    expect(engine.listRecords('expenses')).toHaveLength(3);
  });

  it('evaluates conditions, executes action chains, and manages undo/redo history', () => {
    expect(
      evaluateCondition(
        { leftSource: 'variable', leftKey: 'total', operator: 'gt', rightValue: 10 },
        { variables: { total: 25 } },
      ),
    ).toBe(true);

    const notifications: string[] = [];
    let navigated = '';
    const vars: Record<string, unknown> = {};
    const runtime: RuntimeActionDispatcher = {
      navigate: (p) => { navigated = p; },
      openModal: () => {},
      closeModal: () => {},
      createRecord: () => ({ ok: true, record: { id: '1' } }),
      updateRecord: () => ({ ok: true }),
      deleteRecord: () => true,
      getRecords: () => [],
      aggregate: () => 100,
      groupAggregate: () => [],
      showNotification: (m) => { notifications.push(m); },
      getVariable: (k) => vars[k],
      setVariable: (k, v) => { vars[k] = v; },
      exportCsv: () => '',
      importCsv: () => ({ imported: 0, errors: [] }),
      exportBackup: () => '',
      restoreBackup: () => ({ ok: true }),
      getSearchQuery: () => '',
      setSearchQuery: () => {},
      getFilter: () => null,
      setFilter: () => {},
      getSort: () => null,
      setSort: () => {},
      getPageIndex: () => 1,
      setPageIndex: () => {},
      getFormState: () => ({ title: 'Taxi', amount: 12 }),
      setFormField: () => {},
      resetForm: () => {},
      triggerEvent: () => {},
      executeActionStep: () => {},
      isModalOpen: () => false,
      currentUser: null,
      login: async () => ({ ok: false }),
      register: async () => ({ ok: false }),
      logout: () => {},
      ensureDemoUser: async () => {},
      listAuthUsers: () => [],
      cart: [],
      wishlist: [],
      appliedCoupon: null,
      selectedProductId: null,
      selectProduct: () => {},
      addToCart: () => ({ ok: true }),
      updateCartQuantity: () => {},
      removeFromCart: () => {},
      clearCart: () => {},
      toggleWishlist: () => true,
      applyCoupon: () => ({ ok: true }),
      removeCoupon: () => {},
      getCartTotals: () => ({ itemCount: 0, subtotal: 0, discount: 0, shipping: 0, tax: 0, total: 0, couponCode: null }),
      placeOrder: () => ({ ok: true }),
      updateOrderStatus: () => ({ ok: true }),
      activePageId: 'page_1',
      project: createEmptyProject(),
      isDesignMode: false,
    };

    const res = executeActionSteps(
      [
        { id: 'a1', type: 'action.calculate_sum', params: { collectionId: 'expenses', field: 'amount', variable: 'totalExp' } },
        { id: 'a2', type: 'action.show_notification', params: { message: 'Saved!' } },
        { id: 'a3', type: 'action.navigate', params: { page: 'Dashboard' } },
      ],
      runtime,
    );
    expect(res.aborted).toBe(false);
    expect(res.executed).toBe(3);
    expect(vars.totalExp).toBe(100);
    expect(notifications).toEqual(['Saved!']);
    expect(navigated).toBe('Dashboard');

    const p1 = createEmptyProject({ name: 'V1' });
    const p2 = createEmptyProject({ name: 'V2' });
    let hist = createHistoryState(p1);
    hist = pushHistory(hist, p2);
    expect(hist.present.name).toBe('V2');
    hist = undoHistory(hist);
    expect(hist.present.name).toBe('V1');
    hist = redoHistory(hist);
    expect(hist.present.name).toBe('V2');
  });
});

describe('packages/core — AI template retrieval & validation', () => {
  it('retrieves relevant templates and validates structured AI output safely', () => {
    const reg = createTestRegistry();
    const retrieved = retrieveRelevantTemplates('Add a pie chart and expense button', reg, 4);
    expect(retrieved.length).toBeLessThanOrEqual(4);
    expect(retrieved.some((t) => t.id === 'chart.pie')).toBe(true);

    const project = createEmptyProject({ name: 'Expenses' });
    const prompt = buildAiUserPrompt('Add a pie chart', project, reg);
    expect(prompt).toContain('chart.pie');
    expect(prompt).toContain('commandSchemas');
    expect(AI_SYSTEM_INSTRUCTION).toContain('Never invent template IDs');

    const validAiJson = JSON.stringify({
      summary: 'Added a pie chart to Dashboard',
      unsupported: [],
      commands: [
        { operation: 'ADD_TEMPLATE', templateId: 'chart.pie', page: 'Dashboard', componentId: 'pie_ai' },
      ],
    });
    const okPlan = validateAiResponse(validAiJson, project, reg);
    const fencedPlan = validateAiResponse('```json\n' + validAiJson + '\n```', project, reg);
    expect(fencedPlan.ok).toBe(true);
    expect(fencedPlan.commands).toHaveLength(1);
    expect(validateAiResponse('Sure! Here you go:\n```json\n' + validAiJson + '\n```', project, reg).ok).toBe(false);
    expect(validateAiResponse('```json\n' + validAiJson + '\n```\n```json\n' + validAiJson + '\n```', project, reg).ok).toBe(false);
    expect(validateAiResponse('```json\n{"summary": "x",\n```', project, reg).ok).toBe(false);
    expect(validateAiResponse('```json\n{"summary": 5, "commands": "x"}\n```', project, reg).ok).toBe(false);
    expect(okPlan.ok).toBe(true);
    expect(okPlan.resultingProject.pages[0].components.pie_ai).toBeDefined();

    // Synonym keys emitted by LLMs (e.g., pageId/properties, parentId without page, theme) normalize cleanly
    const synonymAiJson = JSON.stringify({
      summary: 'Added a button and switched theme',
      commands: [
        {
          operation: 'ADD_TEMPLATE',
          templateId: 'ui.button',
          pageId: 'Dashboard',
          id: 'syn_btn',
          properties: { label: 'Export CSV' },
        },
        {
          operation: 'SET_THEME',
          theme: 'dark',
        },
      ],
    });
    const synPlan = validateAiResponse(synonymAiJson, project, reg);
    expect(synPlan.ok).toBe(true);
    expect(synPlan.resultingProject.pages[0].components.syn_btn.props.label).toBe('Export CSV');
    expect(synPlan.resultingProject.theme.mode).toBe('dark');

    // Infers page when parentId points to an existing container on a page
    const withParent = validateAiResponse(
      JSON.stringify({
        summary: 'Add button inside container card',
        commands: [
          { operation: 'ADD_TEMPLATE', templateId: 'layout.card', page: 'Dashboard', componentId: 'card_1' },
          { operation: 'ADD_TEMPLATE', templateId: 'ui.button', parentId: 'card_1', componentId: 'child_btn' },
        ],
      }),
      project,
      reg,
    );
    expect(withParent.ok).toBe(true);
    expect(withParent.resultingProject.pages[0].components.child_btn.parentId).toBe('card_1');

    // Missing page with no parentId still fails cleanly with readable diagnostic (not raw JSON array)
    const missingPagePlan = validateAiResponse(
      JSON.stringify({
        summary: 'Missing page',
        commands: [{ operation: 'ADD_TEMPLATE', templateId: 'ui.button' }],
      }),
      project,
      reg,
    );
    expect(missingPagePlan.ok).toBe(false);
    expect(missingPagePlan.errors[0]).toContain('page: Required');
    expect(missingPagePlan.errors[0]).not.toContain('"code"');

    const badAiJson = JSON.stringify({
      summary: 'Invented template',
      commands: [
        { operation: 'ADD_TEMPLATE', templateId: 'game.physics_engine', page: 'Dashboard' },
      ],
    });
    const badPlan = validateAiResponse(badAiJson, project, reg);
    expect(badPlan.ok).toBe(false);
    expect(badPlan.errors[0]).toContain('Unknown template');
    expect(Object.keys(badPlan.resultingProject.pages[0].components)).toHaveLength(0);
  });

  it('hashes passwords with PBKDF2, seeds demo accounts, and authenticates users in LocalAuthEngine', async () => {
    const storage = new MemoryStorageAdapter();
    const auth = new LocalAuthEngine({ namespace: 'test-auth', storage });

    await auth.ensureDemoUser({
      name: 'Demo User',
      email: 'demo@example.com',
      password: 'Password123!',
      role: 'user',
    });

    // Storage must NEVER hold plaintext password
    const rawUsers = storage.getItem('tf_auth_test-auth_users') || '';
    expect(rawUsers).toContain('demo@example.com');
    expect(rawUsers).not.toContain('Password123!');

    const badLogin = await auth.login('demo@example.com', 'WrongPass');
    expect(badLogin.ok).toBe(false);
    expect(auth.getCurrentUser()).toBeNull();

    const okLogin = await auth.login('demo@example.com', 'Password123!');
    expect(okLogin.ok).toBe(true);
    expect(auth.getCurrentUser()?.email).toBe('demo@example.com');

    auth.logout();
    expect(auth.getCurrentUser()).toBeNull();

    const regOk = await auth.register({
      name: 'Alice',
      email: 'alice@example.com',
      password: 'SecretPassword',
    });
    expect(regOk.ok).toBe(true);
    expect(auth.getCurrentUser()?.name).toBe('Alice');

    const regDup = await auth.register({
      name: 'Alice Clone',
      email: 'alice@example.com',
      password: 'SecretPassword',
    });
    expect(regDup.ok).toBe(false);

    // Retriever boosts auth templates for login prompts
    const authReg = new TemplateRegistry<string>();
    authReg.register({
      manifest: {
        id: 'auth.login_form',
        name: 'Login Form',
        category: 'Auth',
        description: 'Email and password login form with optional demo account',
        version: '1.0.0',
        platforms: ['web', 'android'],
        dependencies: ['react'],
        properties: {},
      },
      render: () => 'login',
    });
    const retrieved = retrieveRelevantTemplates('Add a Login page with a test account', authReg, 5);
    expect(retrieved.some((t) => t.id === 'auth.login_form')).toBe(true);
  });

  it('manages cart, coupons, totals, wishlist, and atomic stock deduction in CommerceEngine', () => {
    const storage = new MemoryStorageAdapter();
    const dataEngine = new DataEngine({
      namespace: 'ecom-test',
      storage,
      collections: [
        {
          id: 'products',
          name: 'Products',
          fields: [
            { name: 'id', label: 'ID', type: 'string' },
            { name: 'name', label: 'Name', type: 'string', required: true },
            { name: 'price', label: 'Price', type: 'number', required: true },
            { name: 'stock', label: 'Stock', type: 'number', required: true },
          ],
          seedData: [
            { id: 'p1', name: 'Headphones', price: 100, stock: 3 },
            { id: 'p2', name: 'Mouse', price: 25, stock: 5 },
          ],
        },
        {
          id: 'coupons',
          name: 'Coupons',
          fields: [
            { name: 'id', label: 'ID', type: 'string' },
            { name: 'code', label: 'Code', type: 'string', required: true },
            { name: 'type', label: 'Type', type: 'select', options: ['percent', 'fixed'] },
            { name: 'value', label: 'Value', type: 'number', required: true },
            { name: 'minOrder', label: 'Min Order', type: 'number' },
            { name: 'active', label: 'Active', type: 'boolean' },
          ],
          seedData: [
            { id: 'c1', code: 'SAVE10', type: 'percent', value: 10, minOrder: 50, active: true },
          ],
        },
        {
          id: 'orders',
          name: 'Orders',
          fields: [
            { name: 'id', label: 'ID', type: 'string' },
            { name: 'orderNumber', label: 'Order #', type: 'string' },
            { name: 'customerName', label: 'Customer', type: 'string' },
            { name: 'customerEmail', label: 'Email', type: 'string' },
            { name: 'shippingAddress', label: 'Address', type: 'string' },
            { name: 'total', label: 'Total', type: 'number' },
            { name: 'status', label: 'Status', type: 'string' },
          ],
          seedData: [],
        },
      ],
    });

    const commerce = new CommerceEngine({ dataEngine, namespace: 'ecom-test', storage });
    expect(commerce.addToCart('p1', 4).ok).toBe(false); // Exceeds stock 3
    expect(commerce.addToCart('p1', 2).ok).toBe(true);
    expect(commerce.toggleWishlist('p1')).toBe(true);

    expect(commerce.applyCoupon('save10').ok).toBe(true);
    const totals = commerce.getCartTotals({ taxRate: 0.1, shippingFee: 10, freeShippingMin: 150 });
    expect(totals.subtotal).toBe(200);
    expect(totals.discount).toBe(20);
    expect(totals.shipping).toBe(0); // 180 >= 150
    expect(totals.tax).toBe(18);
    expect(totals.total).toBe(198);

    const orderRes = commerce.placeOrder({
      customerName: 'John Buyer',
      customerEmail: 'john@example.com',
      shippingAddress: '123 Market St',
      taxRate: 0.1,
      shippingFee: 10,
      freeShippingMin: 150,
    });
    expect(orderRes.ok).toBe(true);
    expect(orderRes.order?.total).toBe(198);
    expect(commerce.getCart()).toHaveLength(0);

    // Product stock decremented atomically from 3 -> 1
    const updatedP1 = dataEngine.listRecords('products').find((p) => p.id === 'p1')!;
    expect(updatedP1.stock).toBe(1);

    // Order status update works
    expect(commerce.updateOrderStatus(String(orderRes.order?.id), 'Shipped').ok).toBe(true);
    expect(dataEngine.listRecords('orders')[0].status).toBe('Shipped');

    // Duplicate order submission with same idempotencyKey returns existing order without double-charging
    commerce.addToCart('p2', 1);
    const idemp1 = commerce.placeOrder({
      customerName: 'John Buyer',
      customerEmail: 'john@example.com',
      shippingAddress: '123 Market St',
      paymentMethod: 'Cash on Delivery',
      idempotencyKey: 'chk-key-1',
    });
    expect(idemp1.ok).toBe(true);
    expect(idemp1.duplicate).toBeUndefined();
    const idemp2 = commerce.placeOrder({
      customerName: 'John Buyer',
      customerEmail: 'john@example.com',
      shippingAddress: '123 Market St',
      paymentMethod: 'Cash on Delivery',
      idempotencyKey: 'chk-key-1',
    });
    expect(idemp2.ok).toBe(true);
    expect(idemp2.duplicate).toBe(true);
    expect(idemp2.order?.id).toBe(idemp1.order?.id);

    // Store analytics distinguishes paid/shipped revenue from pending COD order
    const analytics = commerce.getStoreAnalytics();
    expect(analytics.totalOrders).toBe(2);
    expect(analytics.paidOrders).toBe(1);
    expect(analytics.pendingOrders).toBe(1);
    expect(analytics.totalRevenue).toBe(198);
    expect(analytics.pendingRevenue).toBeGreaterThan(0);
  });

  it('parses Section 6 E-Commerce shorthand DSL (CREATE_STORE, USE, SET, MOVE, REMOVE) and checks compatibility/lockfile', () => {
    const reg = createTestRegistry();
    reg.register({
      manifest: {
        id: 'ecom.product_catalog',
        name: 'Product Grid',
        category: 'Ecommerce',
        description: 'Product grid',
        version: '1.0.0',
        platforms: ['web', 'android'],
        dependencies: ['react'],
        aliases: ['product.grid'],
        requires: ['layout.card'],
        incompatibleWith: ['chart.pie'],
        properties: {
          columns: { type: 'number', label: 'Columns', default: 3, min: 1, max: 6 },
          showPrice: { type: 'boolean', label: 'Show Price', default: true },
        },
      },
      render: () => 'grid',
    });

    const script = `
      CREATE_STORE "My Fashion Shop"
      USE theme.modern
      USE layout.card
      USE product.grid
      SET currency "VND"
      SET primary_color "#2563EB"
      SET product.grid.columns 4
      SET product.grid.show_price true
      ENABLE guest_checkout
      DISABLE product.wishlist
    `;
    const parsed = parseCommandText(script);
    expect(parsed.valid).toBe(true);
    const exec = applyCommands(createEmptyProject(), parsed.commands, reg);
    expect(exec.ok).toBe(true);
    expect(exec.project.name).toBe('My Fashion Shop');
    expect(exec.project.theme.currency).toBe('VND');
    expect(exec.project.theme.primaryColor).toBe('#2563EB');
    expect(exec.project.features).toContain('guest_checkout');
    const gridComp = Object.values(exec.project.pages[0].components).find(
      (c) => c.templateId === 'ecom.product_catalog',
    )!;
    expect(gridComp.props.columns).toBe(4);
    expect(gridComp.props.showPrice).toBe(true);

    // Incompatible template is rejected cleanly
    const conflictParsed = parseCommandText('USE chart.pie');
    const conflictExec = applyCommands(exec.project, conflictParsed.commands, reg);
    expect(conflictExec.ok).toBe(false);
    expect(conflictExec.errors[0].message).toContain('incompatible');

    const lock = reg.generateTemplateLock(exec.project);
    expect(lock.lockfileVersion).toBe(1);
    expect(lock.templates['ecom.product_catalog'].version).toBe('1.0.0');
  });
});

describe('packages/core — migration registry fixtures', () => {
  const page = (components: Record<string, unknown>) => ({
    id: 'p1', name: 'Home', slug: 'home', rootComponentIds: ['b1'], components,
  });
  const base = { id: 'proj', name: 'P', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };

  it('has ordered, contiguous steps', () => {
    expect(MIGRATION_STEPS.map((s) => `${s.from}->${s.to}`)).toEqual(['0.9.0->1.0.0', '1.0.0->1.1.0']);
  });

  it('migrates 0.9.0 fixture with missing component defaults', () => {
    const r = migrateProject({ ...base, schemaVersion: '0.9.0', theme: { mode: 'light' }, pages: [page({ b1: { templateId: 'ui.button' } })] });
    const c = (r.project.pages[0].components as any).b1;
    expect(c).toMatchObject({ id: 'b1', templateVersion: '1.0.0', parentId: null, childIds: [], events: [] });
    expect(r.migratedFrom).toBe('0.9.0');
    expect(r.project.schemaVersion).toBe('1.1.0');
  });

  it('migrates 1.0.0 fixture and legacy string theme', () => {
    const r = migrateProject({ ...base, schemaVersion: '1.0.0', theme: 'dark', pages: [page({ b1: { templateId: 'ui.button' } })] });
    expect(r.project.theme.mode).toBe('dark');
    expect(r.project.schemaVersion).toBe('1.1.0');
  });

  it('strips secrets, does not mutate input, and is idempotent', () => {
    const input = { ...base, schemaVersion: '0.9.0', theme: 'dark', apiKey: 'secret-x', pages: [page({ b1: { templateId: 'ui.button' } })] };
    const snapshot = JSON.parse(JSON.stringify(input));
    const r = migrateProject(input);
    expect(input).toEqual(snapshot);
    expect(JSON.stringify(r.project)).not.toContain('secret-x');
    expect(migrateProject(r.project).project).toEqual(r.project);
  });

  it('rejects future major and warns on newer minor', () => {
    const p = { ...base, theme: { mode: 'light' }, pages: [page({})] };
    expect(() => migrateProject({ ...p, schemaVersion: '2.0.0' })).toThrow(UnsupportedSchemaVersionError);
    const r = migrateProject({ ...p, schemaVersion: '1.9.0' });
    expect(r.warnings.join(' ')).toMatch(/newer/);
    expect(r.project.schemaVersion).toBe('1.1.0');
  });
});

describe('lintCommandScript', () => {
  const registry = new TemplateRegistry();

  it('reports syntax errors with line numbers', () => {
    const r = lintCommandScript('CREATE_APP "X"\nBOGUS_OP foo', registry);
    expect(r.valid).toBe(false);
    expect(r.errors.some(e => e.code === 'DSL_SYNTAX_ERROR' && e.line === 2)).toBe(true);
  });

  it('flags secret-like literals without echoing them', () => {
    const r = lintCommandScript('CREATE_APP "X"\n# key sk-abcdefghijklmnopqrstuvwxyz123456', registry);
    const d = r.errors.find(e => e.code === 'DSL_SECRET_LITERAL_DETECTED');
    expect(d?.line).toBe(2);
    expect(d?.message).not.toContain('abcdefghijkl');
  });

  it('flags unknown templates and unresolved component refs', () => {
    const r = lintCommandScript('CREATE_APP "X"\nADD_TEMPLATE nope.template TO Home\nREMOVE_TEMPLATE ghost', registry);
    const codes = r.errors.map(e => e.code);
    expect(codes).toContain('DSL_UNKNOWN_TEMPLATE');
    expect(codes).toContain('DSL_UNRESOLVED_COMPONENT_REF');
  });
});

describe('DSL deterministic round-trip (e-commerce examples)', () => {
  const normalizeProject = (p: Record<string, unknown>) => {
    const clone = JSON.parse(JSON.stringify(p));
    delete clone.id;
    delete clone.createdAt;
    delete clone.updatedAt;
    return clone;
  };

  for (const file of ['ecommerce.dsl.md', 'ecommerce-advanced.dsl.md']) {
    it(`round-trips ${file} losslessly across two serialize/parse/apply cycles`, async () => {
      const { readFileSync } = await import('node:fs');
      const { resolve } = await import('node:path');
      const { createDefaultRegistry } = await import('../../templates/src/index.js');
      const registry = createDefaultRegistry() as any;
      const md = readFileSync(resolve(__dirname, '../../../examples', file), 'utf8');

      const parsed0 = parseCommandScript(md);
      expect(parsed0.valid).toBe(true);
      expect(parsed0.errors).toHaveLength(0);

      const run = (cmds: any[]) => {
        const r = applyCommands(createEmptyProject(), cmds, registry);
        expect(r.errors).toEqual([]);
        expect(r.ok).toBe(true);
        return r.project;
      };

      const p0 = run(parsed0.commands);

      // Cycle 1: serialize -> markdown -> lint -> parse -> apply
      const t1 = serializeProjectToCommands(p0);
      const md1 = formatCommandMarkdown(t1, p0.name);
      const lint1 = lintCommandScript(md1, registry);
      expect(lint1.errors).toEqual([]);
      expect(lint1.valid).toBe(true);
      const parsed1 = parseCommandScript(md1);
      expect(parsed1.errors).toEqual([]);
      expect(parsed1.valid).toBe(true);
      const p1 = run(parsed1.commands);

      // Cycle 2: serialize -> markdown -> parse -> apply
      const t2 = serializeProjectToCommands(p1);
      const md2 = formatCommandMarkdown(t2, p1.name);
      const parsed2 = parseCommandScript(md2);
      expect(parsed2.errors).toEqual([]);
      expect(parsed2.valid).toBe(true);
      const p2 = run(parsed2.commands);

      expect(t2).toBe(t1);
      expect(md2).toBe(md1);
      expect(normalizeProject(p1)).toEqual(normalizeProject(p0));
      expect(normalizeProject(p2)).toEqual(normalizeProject(p1));
      expect(normalizeProject(p2)).toEqual(normalizeProject(p0));

      // Verify no spurious Dashboard page leaked into the storefront project
      expect(p2.pages.map((pg) => pg.name)).toEqual([
        'Storefront',
        'Product Details',
        'Cart & Checkout',
        'Orders',
        'Admin Panel',
        'Account',
      ]);

      if (file === 'ecommerce.dsl.md') {
        expect(p2.theme.primaryColor).toBe('#235347');
        expect(p2.theme.accentColor).toBe('#06b6d4');
        expect(p2.theme.borderRadius).toBe(12);
        const cartPage = p2.pages.find((pg) => pg.name === 'Cart & Checkout')!;
        expect(cartPage.components.ec_checkout.props.codOnly).toBe(true);
        const accountPage = p2.pages.find((pg) => pg.name === 'Account')!;
        expect(accountPage.components.ec_login.props.enableDemoAccount).toBe(false);
        expect(accountPage.components.ec_login.props.demoPassword).toBe('');
      } else {
        expect(p2.presentation).toBe('cinematic');
        expect(p2.demoPack).toBe('books');
        expect(p2.theme.mode).toBe('dark');
        expect(p2.theme.currency).toBe('VND');
        expect(p2.theme.locale).toBe('vi-VN');
        expect(p2.theme.primaryColor).toBe('#a38b60');
        expect(p2.theme.accentColor).toBe('#e9ce94');
      }
    });
  }

  it('preserves canonical template IDs, escaping, key ordering, advanced properties, and strips secrets', async () => {
    const { createDefaultRegistry } = await import('../../templates/src/index.js');
    const registry = createDefaultRegistry() as any;

    const script = `
      START project.ecommerce_store "Flash & Policy Shop"
      LOOK editorial
      DEMO workspace
      DISABLE local_storage
      ENABLE seo_sitemap
      ADD_PAGE "Policies" ICON "Shield"
      USE marketing.flash_sale TO "Policies" AS promo_flash WITH {"badge":"24h Flash","headline":"Save \\"50%\\"\\nToday\\tNow","subtitle":"Code \`\`\`FLASH\`\`\`\\\\sale"}
      USE seo.meta TO "Policies" AS seo_block WITH {"title":"Store Policies & SEO"}
      UPDATE_PROPERTY "promo_flash" style {"padding":"16px","textAlign":"center"}
      UPDATE_PROPERTY "promo_flash" visibility {"leftSource":"variable","leftKey":"flashActive","operator":"eq","rightValue":true}
      SEED products []
      SET ec_checkout.codOnly true
      SET ec_checkout.shippingFee 25000
      SET ec_checkout.freeShippingMin 500000
    `;

    const parsed0 = parseCommandText(script);
    expect(parsed0.errors).toEqual([]);
    const r0 = applyCommands(createEmptyProject(), parsed0.commands, registry);
    expect(r0.errors).toEqual([]);
    expect(r0.ok).toBe(true);
    const p0 = r0.project;

    // Canonical template IDs resolved from aliases
    const policiesPage = p0.pages.find((pg) => pg.name === 'Policies')!;
    expect(policiesPage.components.promo_flash.templateId).toBe('ecom.hero_banner');
    expect(policiesPage.components.seo_block.templateId).toBe('ecom.coupon_bar');

    // Inject secrets into a cloned copy to verify stripSecrets() invariant before serialization
    const withSecrets = JSON.parse(JSON.stringify(p0));
    withSecrets.apiKey = 'sk-should-never-serialize-root';
    withSecrets.pages[0].components.ec_hero.props.secretKey = 'sk-should-never-serialize-prop';
    withSecrets.collections[0].seedData = [];

    const t1 = projectToCommandText(withSecrets);
    expect(t1).not.toContain('sk-should-never-serialize');
    expect(t1).not.toContain('apiKey');
    expect(t1).not.toContain('secretKey');
    expect(t1).toContain('"ecom.hero_banner"');
    expect(t1).toContain('"ecom.coupon_bar"');
    expect(t1).not.toContain('"marketing.flash_sale"');
    expect(t1).not.toContain('"seo.meta"');

    // Markdown fence adapts cleanly to embedded triple backticks
    const md1 = formatCommandMarkdown(t1, 'Flash & Policy\nShop');
    expect(md1.startsWith('# Flash & Policy Shop\n\n````dsl\n')).toBe(true);

    const parsed1 = parseCommandScript(md1);
    expect(parsed1.errors).toEqual([]);
    const r1 = applyCommands(createEmptyProject(), parsed1.commands, registry);
    expect(r1.errors).toEqual([]);
    expect(r1.ok).toBe(true);
    const p1 = r1.project;

    expect(normalizeProject(p1)).toEqual(normalizeProject(p0));
    expect(p1.demoPack).toBe('workspace');
    expect(p1.collections.find((c) => c.id === 'products')?.seedData).toEqual([]);
    expect(p1.features).not.toContain('local_storage');
    expect(p1.features).toContain('seo_sitemap');

    const roundTrippedFlash = p1.pages.find((pg) => pg.name === 'Policies')!.components.promo_flash;
    expect(roundTrippedFlash.props.headline).toBe('Save "50%"\nToday\tNow');
    expect(roundTrippedFlash.props.subtitle).toBe('Code ```FLASH```\\sale');
    expect(roundTrippedFlash.style).toEqual({ padding: '16px', textAlign: 'center' });
    expect(roundTrippedFlash.visibility).toEqual({
      leftSource: 'variable',
      leftKey: 'flashActive',
      operator: 'eq',
      rightValue: true,
    });

    // Deterministic key ordering regardless of property insertion order
    const reordered = JSON.parse(JSON.stringify(p1));
    const origProps = reordered.pages[0].components.ec_hero.props;
    const reversedProps: Record<string, unknown> = {};
    for (const k of Object.keys(origProps).reverse()) {
      reversedProps[k] = origProps[k];
    }
    reordered.pages[0].components.ec_hero.props = reversedProps;
    expect(projectToCommandText(reordered)).toBe(projectToCommandText(p1));
  });
});

describe('packages/core — action engine recursion guard, safe eval & trace log', () => {
  function makeMockRuntime(
    overrides: Partial<RuntimeActionDispatcher> = {},
    vars: Record<string, unknown> = {},
  ): RuntimeActionDispatcher {
    return {
      navigate: () => {},
      openModal: () => {},
      closeModal: () => {},
      createRecord: () => ({ ok: true, record: { id: '1' } }),
      updateRecord: () => ({ ok: true }),
      deleteRecord: () => true,
      getRecords: () => [],
      aggregate: () => 42,
      groupAggregate: () => [],
      showNotification: () => {},
      getVariable: (k) => vars[k],
      setVariable: (k, v) => { vars[k] = v; },
      exportCsv: () => 'id,name\n1,Test',
      importCsv: () => ({ imported: 0, errors: [] }),
      exportBackup: () => '',
      restoreBackup: () => ({ ok: true }),
      getSearchQuery: () => '',
      setSearchQuery: () => {},
      getFilter: () => null,
      setFilter: () => {},
      getSort: () => null,
      setSort: () => {},
      getPageIndex: () => 1,
      setPageIndex: () => {},
      getFormState: () => ({ title: 'Taxi', amount: 12 }),
      setFormField: () => {},
      resetForm: () => {},
      triggerEvent: () => {},
      executeActionStep: () => {},
      isModalOpen: () => false,
      currentUser: null,
      login: async () => ({ ok: false }),
      register: async () => ({ ok: false }),
      logout: () => {},
      ensureDemoUser: async () => {},
      listAuthUsers: () => [],
      cart: [],
      wishlist: [],
      appliedCoupon: null,
      selectedProductId: null,
      selectProduct: () => {},
      addToCart: () => ({ ok: true }),
      updateCartQuantity: () => {},
      removeFromCart: () => {},
      clearCart: () => {},
      toggleWishlist: () => true,
      applyCoupon: () => ({ ok: true }),
      removeCoupon: () => {},
      getCartTotals: () => ({ itemCount: 0, subtotal: 0, discount: 0, shipping: 0, tax: 0, total: 0, couponCode: null }),
      placeOrder: () => ({ ok: true }),
      updateOrderStatus: () => ({ ok: true }),
      activePageId: 'page_1',
      project: createEmptyProject(),
      isDesignMode: false,
      ...overrides,
    };
  }

  it('halts cyclic action chains with ActionExecutionLimitError at default and custom maxDepth', () => {
    expect(DEFAULT_ACTION_MAX_DEPTH).toBe(16);
    expect(DEFAULT_ACTION_MAX_STEPS).toBe(64);

    let visits = 0;
    const cyclicRuntime = makeMockRuntime({
      navigate: (page) => {
        visits += 1;
        const nextPage = page === 'PageA' ? 'PageB' : 'PageA';
        executeActionSteps(
          [{ id: `cycle_${visits}`, type: 'action.navigate', params: { page: nextPage } }],
          cyclicRuntime,
        );
      },
    });

    let caughtDefault: unknown;
    try {
      executeActionSteps(
        [{ id: 'start', type: 'action.navigate', params: { page: 'PageA' } }],
        cyclicRuntime,
        undefined,
        undefined,
        { trace: true },
      );
    } catch (err) {
      caughtDefault = err;
    }

    expect(caughtDefault).toBeInstanceOf(ActionExecutionLimitError);
    const defaultErr = caughtDefault as ActionExecutionLimitError;
    expect(defaultErr.limitType).toBe('maxDepth');
    expect(defaultErr.limit).toBe(16);
    expect(defaultErr.actual).toBe(17);
    expect(defaultErr.trace?.length).toBe(16);

    // Custom maxDepth recovers cleanly and allows subsequent valid executions
    let caughtCustom: unknown;
    try {
      executeActionSteps(
        [{ id: 'start_custom', type: 'action.navigate', params: { page: 'PageA' } }],
        cyclicRuntime,
        undefined,
        undefined,
        { maxDepth: 3 },
      );
    } catch (err) {
      caughtCustom = err;
    }
    expect(caughtCustom).toBeInstanceOf(ActionExecutionLimitError);
    expect((caughtCustom as ActionExecutionLimitError).limit).toBe(3);
    expect((caughtCustom as ActionExecutionLimitError).actual).toBe(4);

    // After recovery, normal non-cyclic execution still succeeds
    const cleanRuntime = makeMockRuntime();
    const okRes = executeActionSteps(
      [{ id: 'ok1', type: 'action.show_notification', params: { message: 'Recovered' } }],
      cleanRuntime,
    );
    expect(okRes.executed).toBe(1);
    expect(okRes.aborted).toBe(false);
  });

  it('enforces default and custom maxSteps across flat and nested action chains', () => {
    const runtime = makeMockRuntime();
    const makeSteps = (count: number) =>
      Array.from({ length: count }, (_, i) => ({
        id: `s_${i + 1}`,
        type: 'action.update_variable' as const,
        params: { variable: 'counter', value: i + 1 },
      }));

    // Exactly 64 steps passes under default limit
    const exactRes = executeActionSteps(makeSteps(64), runtime);
    expect(exactRes.executed).toBe(64);
    expect(exactRes.aborted).toBe(false);

    // 65 steps throws ActionExecutionLimitError (maxSteps)
    let caught: unknown;
    try {
      executeActionSteps(makeSteps(65), runtime);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ActionExecutionLimitError);
    expect((caught as ActionExecutionLimitError).limitType).toBe('maxSteps');
    expect((caught as ActionExecutionLimitError).limit).toBe(64);
    expect((caught as ActionExecutionLimitError).actual).toBe(65);

    // Custom maxSteps spans nested re-entrant executions
    const nestedRuntime = makeMockRuntime({
      navigate: () => {
        executeActionSteps(makeSteps(4), nestedRuntime);
      },
    });
    expect(() =>
      executeActionSteps(
        [
          { id: 'n1', type: 'action.update_variable', params: { variable: 'a', value: 1 } },
          { id: 'n2', type: 'action.navigate', params: { page: 'Sub' } },
        ],
        nestedRuntime,
        undefined,
        undefined,
        { maxSteps: 5 },
      ),
    ).toThrow(ActionExecutionLimitError);
  });

  it('rejects prototype-chain keys in condition evaluation and template interpolation without eval/Function', async () => {
    const ctx = {
      variables: { total: 25, user: { name: 'Ada', role: 'admin' } },
      form: { title: 'Coffee' },
      payload: { id: 'rec_1', items: [{ title: 'Espresso' }] },
    };

    // Valid condition evaluation & nested safe path access
    expect(
      evaluateCondition(
        { leftSource: 'variable', leftKey: 'user.role', operator: 'eq', rightValue: 'admin' },
        ctx,
      ),
    ).toBe(true);
    // Inherited Object.prototype property is treated as missing (not leaked)
    expect(
      evaluateCondition(
        { leftSource: 'variable', leftKey: 'toString', operator: 'isNotEmpty' },
        ctx,
      ),
    ).toBe(false);

    // Prototype-chain keys rejected in evaluateCondition
    for (const badKey of [
      '__proto__',
      'constructor',
      'prototype',
      'user.__proto__.polluted',
      'user.constructor.prototype',
      'user["__proto__"]',
    ]) {
      expect(() =>
        evaluateCondition({ leftSource: 'variable', leftKey: badKey, operator: 'isNotEmpty' }, ctx),
      ).toThrow(UnsafeExpressionError);
    }

    // Valid template interpolation
    expect(
      interpolateTemplate(
        'Order {{payload.id}} for {{variables.user.name}}: {{form.title}} ({{payload.items[0].title}})',
        ctx,
      ),
    ).toBe('Order rec_1 for Ada: Coffee (Espresso)');
    expect(interpolateTemplate('Plain text with no tokens', ctx)).toBe('Plain text with no tokens');
    expect(interpolateTemplate('Inherited {{variables.toString}}', ctx)).toBe('Inherited ');

    // Prototype-chain keys and arbitrary code expressions rejected in interpolateTemplate
    for (const badTemplate of [
      '{{__proto__}}',
      '{{constructor}}',
      '{{prototype}}',
      '{{variables.__proto__.polluted}}',
      '{{variables.user.constructor.prototype}}',
      '{{form["__proto__"]}}',
      "{{payload['constructor']}}",
      '{{process.exit(1)}}',
      '{{1 + 1}}',
      '{{}}',
    ]) {
      expect(() => interpolateTemplate(badTemplate, ctx)).toThrow(UnsafeExpressionError);
    }

    // Action execution interpolates safe templates and rejects prototype keys in templates & targets
    const notifications: string[] = [];
    const vars: Record<string, unknown> = { greeting: 'Welcome' };
    const runtime = makeMockRuntime(
      {
        showNotification: (m) => { notifications.push(m); },
      },
      vars,
    );
    executeActionSteps(
      [
        { id: 't1', type: 'action.calculate_sum', params: { collectionId: 'expenses', field: 'amount', variable: 'totalExp' } },
        { id: 't2', type: 'action.show_notification', params: { message: '{{variables.greeting}} {{form.title}}: {{variables.totalExp}}' } },
      ],
      runtime,
      undefined,
      'form_1',
    );
    expect(notifications).toEqual(['Welcome Taxi: 42']);

    expect(() =>
      executeActionSteps(
        [{ id: 'bad_tpl', type: 'action.show_notification', params: { message: 'Leak {{variables.constructor.name}}' } }],
        runtime,
      ),
    ).toThrow(UnsafeExpressionError);

    expect(() =>
      executeActionSteps(
        [{ id: 'bad_var', type: 'action.update_variable', params: { variable: '__proto__', value: 'polluted' } }],
        runtime,
      ),
    ).toThrow(UnsafeExpressionError);

    expect(() =>
      evaluateCondition(
        { leftSource: 'variable', leftKey: 'total', operator: 'eq', rightValue: '{{__proto__.polluted}}' },
        ctx,
      ),
    ).toThrow(UnsafeExpressionError);

    expect(() =>
      executeActionSteps(
        [
          {
            id: 'bad_params',
            type: 'action.create_record',
            params: JSON.parse('{"collectionId":"expenses","data":{"__proto__":{"polluted":true}}}'),
          },
        ],
        runtime,
      ),
    ).toThrow(UnsafeExpressionError);

    // Static invariant: zero eval() or new Function() in action engine source
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const engineSource = readFileSync(resolve(__dirname, '../src/actions/engine.ts'), 'utf8');
    expect(engineSource).not.toMatch(/\beval\s*\(/);
    expect(engineSource).not.toMatch(/\bnew\s+Function\b/);
    expect(engineSource).not.toMatch(/\bFunction\s*\(/);
  });

  it('returns an optional structured execution trace for executed, skipped, and aborted steps', () => {
    const vars: Record<string, unknown> = { allowNav: false };
    const runtime = makeMockRuntime(
      {
        createRecord: () => ({ ok: false, error: 'Amount must be positive' }),
      },
      vars,
    );

    const steps = [
      { id: 's1', type: 'action.calculate_sum' as const, params: { collectionId: 'expenses', field: 'amount', variable: 'sum' } },
      {
        id: 's2',
        type: 'action.navigate' as const,
        params: { page: 'Reports' },
        condition: { leftSource: 'variable' as const, leftKey: 'allowNav', operator: 'eq' as const, rightValue: true },
      },
      { id: 's3', type: 'action.create_record' as const, params: { collectionId: 'expenses' } },
    ];

    // Trace is omitted unless requested
    const noTraceRes = executeActionSteps(steps, runtime);
    expect(noTraceRes.trace).toBeUndefined();

    // Trace records step, actionType, target, durationMs, status
    const tracedRes = executeActionSteps(steps, runtime, undefined, undefined, { trace: true });
    expect(tracedRes.aborted).toBe(true);
    expect(tracedRes.executed).toBe(1);
    expect(tracedRes.error).toBe('Amount must be positive');
    expect(tracedRes.trace).toHaveLength(3);

    const [t1, t2, t3] = tracedRes.trace!;
    expect(t1).toMatchObject({ step: 1, actionType: 'action.calculate_sum', target: 'expenses', status: 'executed' });
    expect(t1.durationMs).toBeGreaterThanOrEqual(0);
    expect(t2).toMatchObject({ step: 2, actionType: 'action.navigate', target: 'Reports', status: 'skipped' });
    expect(t2.durationMs).toBeGreaterThanOrEqual(0);
    expect(t3).toMatchObject({ step: 3, actionType: 'action.create_record', target: 'expenses', status: 'aborted' });
    expect(t3.durationMs).toBeGreaterThanOrEqual(0);

    // Nested chained executions are included in the shared trace with accurate depth & step numbers
    const chainedRuntime = makeMockRuntime({
      navigate: (page) => {
        if (page === 'Details') {
          executeActionSteps(
            [{ id: 'child_1', type: 'action.open_modal', params: { modalId: 'detail_modal' } }],
            chainedRuntime,
          );
        }
      },
    });
    const chainedRes = executeActionSteps(
      [{ id: 'parent_1', type: 'action.navigate', params: { page: 'Details' } }],
      chainedRuntime,
      undefined,
      undefined,
      { trace: true },
    );
    expect(chainedRes.aborted).toBe(false);
    expect(chainedRes.trace).toHaveLength(2);
    expect(chainedRes.trace![0]).toMatchObject({
      step: 1,
      actionType: 'action.navigate',
      target: 'Details',
      status: 'executed',
      depth: 1,
    });
    expect(chainedRes.trace![1]).toMatchObject({
      step: 2,
      actionType: 'action.open_modal',
      target: 'detail_modal',
      status: 'executed',
      depth: 2,
    });
  });
});

describe('packages/core — HistoryManager snapshot compaction & bounded stack cap', () => {
  const fixedTs = '2026-01-01T00:00:00.000Z';
  const makeProject = (name: string, label = 'Click') => {
    const p = createEmptyProject({ id: 'hist_proj', name });
    p.createdAt = fixedTs;
    p.updatedAt = fixedTs;
    p.pages[0].components.btn_1 = {
      id: 'btn_1',
      templateId: 'ui.button',
      templateVersion: '1.0.0',
      props: { label, color: '#2563EB' },
      parentId: null,
      childIds: [],
      events: [],
    };
    p.pages[0].rootComponentIds = ['btn_1'];
    return p;
  };

  it('enforces default maxEntries (50) and custom bounded ring-buffer eviction in O(1)', () => {
    expect(DEFAULT_HISTORY_MAX_ENTRIES).toBe(50);

    // Default cap of 50
    const defaultMgr = new HistoryManager(makeProject('V0'));
    expect(defaultMgr.maxEntries).toBe(50);
    expect(defaultMgr.canUndo).toBe(false);
    expect(defaultMgr.canRedo).toBe(false);

    for (let i = 1; i <= 75; i += 1) {
      expect(defaultMgr.push(makeProject(`V${i}`))).toBe(true);
    }
    expect(defaultMgr.undoCount).toBe(50);
    expect(defaultMgr.present.name).toBe('V75');

    // Undo all 50 retained frames (V74 down to V25); V0..V24 were evicted
    let lastName = defaultMgr.present.name;
    let steps = 0;
    while (defaultMgr.canUndo) {
      const prev = defaultMgr.undo();
      expect(prev).not.toBeNull();
      lastName = prev!.name;
      steps += 1;
    }
    expect(steps).toBe(50);
    expect(lastName).toBe('V25');
    expect(defaultMgr.undo()).toBeNull();
    expect(defaultMgr.canUndo).toBe(false);
    expect(defaultMgr.canRedo).toBe(true);
    expect(defaultMgr.redoCount).toBe(50);

    // Custom small cap with many wrap-arounds
    const smallMgr = new HistoryManager(makeProject('S0'), { maxEntries: 3 });
    for (let i = 1; i <= 12; i += 1) {
      smallMgr.push(makeProject(`S${i}`));
    }
    expect(smallMgr.undoCount).toBe(3);
    expect(smallMgr.present.name).toBe('S12');
    expect(smallMgr.undo()?.name).toBe('S11');
    expect(smallMgr.undo()?.name).toBe('S10');
    expect(smallMgr.undo()?.name).toBe('S9');
    expect(smallMgr.canUndo).toBe(false);
    expect(smallMgr.undo()).toBeNull();

    // Redo back up and verify order
    expect(smallMgr.redo()?.name).toBe('S10');
    expect(smallMgr.redo()?.name).toBe('S11');
    expect(smallMgr.redo()?.name).toBe('S12');
    expect(smallMgr.canRedo).toBe(false);
    expect(smallMgr.redo()).toBeNull();

    // Zero cap keeps present updated without storing undo entries
    const zeroMgr = new HistoryManager(makeProject('Z0'), 0);
    expect(zeroMgr.maxEntries).toBe(0);
    expect(zeroMgr.push(makeProject('Z1'))).toBe(true);
    expect(zeroMgr.present.name).toBe('Z1');
    expect(zeroMgr.canUndo).toBe(false);
    expect(zeroMgr.undoCount).toBe(0);

    // Cap of 1 retains only the single most recent prior frame in both class and functional APIs
    const oneMgr = new HistoryManager(makeProject('O0'), 1);
    oneMgr.push(makeProject('O1'));
    oneMgr.push(makeProject('O2'));
    expect(oneMgr.undoCount).toBe(1);
    expect(oneMgr.undo()?.name).toBe('O1');
    expect(oneMgr.canUndo).toBe(false);

    let oneHist = createHistoryState(makeProject('O0'), 1);
    oneHist = pushHistory(oneHist, makeProject('O1'));
    oneHist = pushHistory(oneHist, makeProject('O2'));
    expect(oneHist.past.map((p) => p.name)).toEqual(['O1']);
  });

  it('skips consecutive identical snapshots (including reordered keys) and clears redo on new mutations', () => {
    const p1 = makeProject('V1', 'Save');
    const mgr = new HistoryManager(p1, { maxEntries: 10 });

    // Identical snapshot is skipped
    expect(mgr.push(makeProject('V1', 'Save'))).toBe(false);
    expect(mgr.canUndo).toBe(false);
    expect(mgr.undoCount).toBe(0);

    // Identical snapshot with reordered object keys is also deduplicated
    const reordered = makeProject('V1', 'Save');
    reordered.pages[0].components.btn_1.props = { color: '#2563EB', label: 'Save' };
    expect(mgr.push(reordered)).toBe(false);
    expect(mgr.undoCount).toBe(0);

    // Distinct mutations push normally
    expect(mgr.push(makeProject('V2', 'Update'))).toBe(true);
    expect(mgr.push(makeProject('V3', 'Publish'))).toBe(true);
    expect(mgr.undoCount).toBe(2);

    // Undo once so redo stack has V3
    expect(mgr.undo()?.name).toBe('V2');
    expect(mgr.canUndo).toBe(true);
    expect(mgr.canRedo).toBe(true);
    expect(mgr.redoCount).toBe(1);

    // Pushing a no-op identical to current present (V2) must NOT wipe redo stack
    expect(mgr.push(makeProject('V2', 'Update'))).toBe(false);
    expect(mgr.canRedo).toBe(true);
    expect(mgr.redoCount).toBe(1);

    // Pushing a genuinely new mutation (V4) clears the redo stack
    expect(mgr.push(makeProject('V4', 'Branch'))).toBe(true);
    expect(mgr.canRedo).toBe(false);
    expect(mgr.redoCount).toBe(0);
    expect(mgr.redo()).toBeNull();
    expect(mgr.undoCount).toBe(2);
    expect(mgr.undo()?.name).toBe('V2');
    expect(mgr.undo()?.name).toBe('V1');
  });

  it('returns deep-cloned snapshots from present, undo, and redo so caller mutations never corrupt stored frames', () => {
    const p1 = makeProject('V1', 'Original 1');
    const p2 = makeProject('V2', 'Original 2');
    const mgr = new HistoryManager(p1);

    // Mutating original input after constructor must not corrupt stored V1
    p1.name = 'Mutated Input 1';
    p1.pages[0].components.btn_1.props.label = 'Corrupted Input 1';
    expect(mgr.present.name).toBe('V1');
    expect(mgr.present.pages[0].components.btn_1.props.label).toBe('Original 1');

    // Mutating snapshot returned by present getter must not corrupt internal state
    const currentView = mgr.present;
    currentView.name = 'Mutated Present View';
    currentView.pages[0].components.btn_1.props.label = 'Corrupted Present View';
    expect(mgr.present.name).toBe('V1');
    expect(mgr.present.pages[0].components.btn_1.props.label).toBe('Original 1');

    // Push p2 then mutate p2 externally
    mgr.push(p2);
    p2.name = 'Mutated Input 2';
    p2.pages[0].components.btn_1.props.label = 'Corrupted Input 2';
    expect(mgr.present.name).toBe('V2');

    // Undo to V1 and mutate returned snapshot deeply
    const undone = mgr.undo()!;
    expect(undone.name).toBe('V1');
    undone.name = 'Mutated Undo';
    undone.pages[0].components.btn_1.props.label = 'Corrupted Undo';

    // Redo to V2 and mutate returned snapshot deeply
    const redone = mgr.redo()!;
    expect(redone.name).toBe('V2');
    redone.name = 'Mutated Redo';
    redone.pages[0].components.btn_1.props.label = 'Corrupted Redo';

    // Re-verifying both frames via undo/redo confirms zero corruption
    const undoneAgain = mgr.undo()!;
    expect(undoneAgain.name).toBe('V1');
    expect(undoneAgain.pages[0].components.btn_1.props.label).toBe('Original 1');

    const redoneAgain = mgr.redo()!;
    expect(redoneAgain.name).toBe('V2');
    expect(redoneAgain.pages[0].components.btn_1.props.label).toBe('Original 2');
  });

  it('maintains accurate canUndo/canRedo invariants across push, undo, redo, clear, and functional helpers', () => {
    const mgr = new HistoryManager(makeProject('A'));
    expect(mgr.canUndo).toBe(false);
    expect(mgr.canRedo).toBe(false);

    mgr.push(makeProject('B'));
    expect(mgr.canUndo).toBe(true);
    expect(mgr.canRedo).toBe(false);

    mgr.push(makeProject('C'));
    mgr.undo();
    expect(mgr.canUndo).toBe(true);
    expect(mgr.canRedo).toBe(true);

    // clear() resets both stacks while preserving present
    mgr.clear();
    expect(mgr.canUndo).toBe(false);
    expect(mgr.canRedo).toBe(false);
    expect(mgr.undoCount).toBe(0);
    expect(mgr.redoCount).toBe(0);
    expect(mgr.present.name).toBe('B');
    expect(mgr.push(makeProject('B'))).toBe(false);

    // clear(nextPresent) resets both stacks and replaces present
    mgr.push(makeProject('D'));
    expect(mgr.canUndo).toBe(true);
    mgr.clear(makeProject('Fresh'));
    expect(mgr.canUndo).toBe(false);
    expect(mgr.canRedo).toBe(false);
    expect(mgr.present.name).toBe('Fresh');

    // toState / fromState round-trip preserves stacks and cap
    mgr.push(makeProject('F2'));
    mgr.push(makeProject('F3'));
    mgr.undo();
    const exported = mgr.toState();
    expect(exported.past.map((p) => p.name)).toEqual(['Fresh']);
    expect(exported.present.name).toBe('F2');
    expect(exported.future.map((p) => p.name)).toEqual(['F3']);

    const restored = HistoryManager.fromState(exported);
    expect(restored.canUndo).toBe(true);
    expect(restored.canRedo).toBe(true);
    expect(restored.redo()?.name).toBe('F3');
    expect(restored.undo()?.name).toBe('F2');
    expect(restored.undo()?.name).toBe('Fresh');
    expect(restored.canUndo).toBe(false);

    // Functional HistoryState helpers enforce deduplication, cap, clear, and flags
    let hist = createHistoryState(makeProject('H0'), 2);
    expect(canUndoHistory(hist)).toBe(false);
    expect(canRedoHistory(hist)).toBe(false);

    // No-op push returns identical reference
    const sameRef = pushHistory(hist, makeProject('H0'));
    expect(sameRef).toBe(hist);

    hist = pushHistory(hist, makeProject('H1'));
    hist = pushHistory(hist, makeProject('H2'));
    hist = pushHistory(hist, makeProject('H3'));
    expect(hist.past.map((p) => p.name)).toEqual(['H1', 'H2']);
    expect(canUndoHistory(hist)).toBe(true);
    expect(canRedoHistory(hist)).toBe(false);

    hist = undoHistory(hist);
    expect(hist.present.name).toBe('H2');
    expect(canRedoHistory(hist)).toBe(true);

    // No-op push in functional API also preserves redo stack
    const noopAfterUndo = pushHistory(hist, makeProject('H2'));
    expect(noopAfterUndo).toBe(hist);
    expect(canRedoHistory(noopAfterUndo)).toBe(true);

    // Clear functional history
    const cleared = clearHistory(hist);
    expect(canUndoHistory(cleared)).toBe(false);
    expect(canRedoHistory(cleared)).toBe(false);
    expect(cleared.present.name).toBe('H2');
  });
});

describe('packages/core — security validator hardening (T23)', () => {
  it('assertSafeObject recursively rejects forbidden prototype keys across nested objects, arrays, and null-prototype records', () => {
    // Safe nested structure and shared DAG reference pass
    const sharedLeaf = { id: 'leaf', tags: ['a', 'b'] };
    expect(() =>
      assertSafeObject({
        pages: [{ id: 'p1', nested: [sharedLeaf, { extra: sharedLeaf }] }],
        nullProto: Object.assign(Object.create(null), { safe: 123 }),
      }),
    ).not.toThrow();

    // __proto__, constructor, and prototype rejected at every nesting level (objects & arrays)
    const protoInArray = JSON.parse('{"pages": [{"items": [{"__proto__": {"isAdmin": true}}]}]}');
    expect(() => assertSafeObject(protoInArray)).toThrow(/Forbidden prototype key "__proto__"/);

    const constructorInMatrix = { matrix: [[{ deep: { constructor: { prototype: { polluted: true } } } }]] };
    expect(() => assertSafeObject(constructorInMatrix)).toThrow(/Forbidden prototype key "constructor"/);

    const prototypeInArray = { list: [{ prototype: { evil: true } }] };
    expect(() => assertSafeObject(prototypeInArray)).toThrow(/Forbidden prototype key "prototype"/);

    // Non-enumerable forbidden key on plain object and null-prototype object
    const nonEnumObj: Record<string, unknown> = { ok: true };
    Object.defineProperty(nonEnumObj, 'prototype', { value: { p: 1 }, enumerable: false });
    expect(() => assertSafeObject({ wrapper: [nonEnumObj] })).toThrow(/Forbidden prototype key "prototype"/);

    const nullProtoBad = Object.create(null) as Record<string, unknown>;
    nullProtoBad.constructor = { polluted: true };
    expect(() => assertSafeObject({ nested: nullProtoBad })).toThrow(/Forbidden prototype key "constructor"/);

    // Forbidden own key attached directly onto an Array instance
    const poisonedArray: unknown[] = [{ ok: true }];
    Object.defineProperty(poisonedArray, '__proto__', { value: { polluted: true }, enumerable: true });
    expect(() => assertSafeObject({ items: poisonedArray })).toThrow(/Forbidden prototype key "__proto__"/);

    // Extra non-index property on an Array holding a nested forbidden key
    const arrayWithMeta: unknown[] & { meta?: unknown } = [1, 2];
    arrayWithMeta.meta = JSON.parse('{"__proto__": {"polluted": true}}');
    expect(() => assertSafeObject({ items: arrayWithMeta })).toThrow(/Forbidden prototype key "__proto__"/);
  });

  it('assertSafeObject enforces cycle and maximum depth protection without stack overflow', () => {
    // Self-referential object cycle throws controlled circular reference error (not RangeError)
    const cyclicObj: Record<string, unknown> = { name: 'cycle' };
    cyclicObj.self = cyclicObj;
    expect(() => assertSafeObject(cyclicObj)).toThrow(/Circular reference detected/);

    // Cyclic array throws controlled circular reference error
    const cyclicArr: unknown[] = [1];
    cyclicArr.push(cyclicArr);
    expect(() => assertSafeObject({ arr: cyclicArr })).toThrow(/Circular reference detected/);

    // Excessively deep nesting exceeds default max depth
    expect(DEFAULT_SAFE_OBJECT_MAX_DEPTH).toBe(64);
    let deep: Record<string, unknown> = { leaf: true };
    for (let i = 0; i < DEFAULT_SAFE_OBJECT_MAX_DEPTH + 1; i += 1) {
      deep = { child: deep };
    }
    expect(() => assertSafeObject(deep)).toThrow(/Maximum object nesting depth/);

    // Custom maxDepth boundary check
    expect(() => assertSafeObject({ a: { b: { c: 1 } } }, 'root', { maxDepth: 2 })).not.toThrow();
    expect(() => assertSafeObject({ a: { b: { c: {} } } }, 'root', { maxDepth: 2 })).toThrow(
      /Maximum object nesting depth \(2\) exceeded at root\.a\.b\.c/,
    );

    // Wide shared DAG does not blow up exponentially and still enforces maxDepth accurately
    let dag: Record<string, unknown> = { leaf: 1 };
    for (let i = 0; i < 20; i += 1) {
      dag = { left: dag, right: dag };
    }
    expect(() => assertSafeObject(dag)).not.toThrow();
    expect(() => assertSafeObject(dag, 'root', { maxDepth: 10 })).toThrow(/Maximum object nesting depth/);
  });

  it('sanitizeCsvCell neutralizes leading whitespace/control formula payloads and escapes quotes and newlines', () => {
    // Classic formula payloads
    expect(sanitizeCsvCell('=1+1')).toBe("'=1+1");
    expect(sanitizeCsvCell('+SUM(A1:A2)')).toBe("'+SUM(A1:A2)");
    expect(sanitizeCsvCell('-2+3')).toBe("'-2+3");
    expect(sanitizeCsvCell('@SUM(1,2)')).toBe('"\'@SUM(1,2)"');

    // Leading whitespace and control characters before formula triggers
    expect(sanitizeCsvCell('\t=1+1')).toBe("'\t=1+1");
    expect(sanitizeCsvCell('\r@SUM(A1:A2)')).toBe('"\'\r@SUM(A1:A2)"');
    expect(sanitizeCsvCell('  =1+1')).toBe("'  =1+1");
    expect(sanitizeCsvCell('   +cmd|"/C calc"!A0')).toBe('"\'   +cmd|""/C calc""!A0"');
    expect(sanitizeCsvCell('  -2+3')).toBe("'  -2+3");
    expect(sanitizeCsvCell('\n=HYPERLINK("http://evil.com")')).toBe('"\'\n=HYPERLINK(""http://evil.com"")"');
    expect(sanitizeCsvCell('\u0000=1+1')).toBe("'\u0000=1+1");
    expect(sanitizeCsvCell('\u000b\t=1+1')).toBe("'\u000b\t=1+1");
    expect(sanitizeCsvCell('\t-42.5')).toBe("'\t-42.5");
    expect(sanitizeCsvCell('  -42.5')).toBe("'  -42.5");
    expect(sanitizeCsvCell('\t')).toBe("'\t");
    expect(sanitizeCsvCell('\r')).toBe('"\'\r"');
    expect(sanitizeCsvCell('+12345')).toBe("'+12345");

    // Embedded quotes, commas, and newlines are properly quoted and escaped
    expect(sanitizeCsvCell('Hello, "World"')).toBe('"Hello, ""World"""');
    expect(sanitizeCsvCell('Line 1\nLine 2')).toBe('"Line 1\nLine 2"');
    expect(sanitizeCsvCell('Line 1\r\n"Quoted"')).toBe('"Line 1\r\n""Quoted"""');

    // Safe finite numbers, plain numeric strings, empty/nullish, and normal text remain intact
    expect(sanitizeCsvCell(-42.5)).toBe('-42.5');
    expect(sanitizeCsvCell(0)).toBe('0');
    expect(sanitizeCsvCell('-42.5')).toBe('-42.5');
    expect(sanitizeCsvCell('123.45')).toBe('123.45');
    expect(sanitizeCsvCell('Coffee')).toBe('Coffee');
    expect(sanitizeCsvCell(null)).toBe('');
    expect(sanitizeCsvCell(undefined)).toBe('');
  });

  it('isSafeUrl rejects control characters, obfuscated/dangerous schemes, protocol-relative, and malformed URLs while permitting safe URLs', () => {
    // Permitted safe schemes and relative paths
    expect(isSafeUrl('https://example.com/a.png')).toBe(true);
    expect(isSafeUrl('https://example.com/path?x=1&y=2#section')).toBe(true);
    expect(isSafeUrl('http://localhost:4178/dashboard')).toBe(true);
    expect(isSafeUrl('http://127.0.0.1:3000/api/health')).toBe(true);
    expect(isSafeUrl('mailto:support@example.com')).toBe(true);
    expect(isSafeUrl('mailto:support@example.com?subject=Order%20Help')).toBe(true);
    expect(isSafeUrl('MAILTO:hello@shop.vn')).toBe(true);
    expect(isSafeUrl('tel:+84901234567')).toBe(true);
    expect(isSafeUrl('tel:+1-800-555-0199')).toBe(true);
    expect(isSafeUrl('tel:(555) 123-4567')).toBe(true);
    expect(isSafeUrl('/')).toBe(true);
    expect(isSafeUrl('/products/123')).toBe(true);
    expect(isSafeUrl('/demo-media/hero.png')).toBe(true);
    expect(isSafeUrl('/search?q=coffee#results')).toBe(true);
    expect(isSafeUrl('#pricing')).toBe(true);
    expect(isSafeUrl('assets/logo.png')).toBe(true);
    expect(isSafeUrl('./assets/logo.png')).toBe(true);
    expect(isSafeUrl('data:image/png;base64,AAAA')).toBe(true);
    expect(isSafeUrl('')).toBe(true);

    // Rejected dangerous and obfuscated schemes
    expect(isSafeUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeUrl('JAVASCRIPT:alert(1)')).toBe(false);
    expect(isSafeUrl('  javascript:alert(1)')).toBe(false);
    expect(isSafeUrl('java\tscript:alert(1)')).toBe(false);
    expect(isSafeUrl('java\nscript:alert(1)')).toBe(false);
    expect(isSafeUrl('java\rscript:alert(1)')).toBe(false);
    expect(isSafeUrl('java\u0000script:alert(1)')).toBe(false);
    expect(isSafeUrl('vbscript:msgbox(1)')).toBe(false);
    expect(isSafeUrl('VB\tScript:Execute("x")')).toBe(false);
    expect(isSafeUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeUrl('data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==')).toBe(false);
    expect(isSafeUrl('data:image/svg+xml,<svg onload=alert(1)>')).toBe(false);
    expect(isSafeUrl('file:///etc/passwd')).toBe(false);
    expect(isSafeUrl('ftp://example.com/file.zip')).toBe(false);

    // Rejected protocol-relative, backslash bypass, and path traversal
    expect(isSafeUrl('//evil.com')).toBe(false);
    expect(isSafeUrl('//evil.com/script.js')).toBe(false);
    expect(isSafeUrl('///evil.com')).toBe(false);
    expect(isSafeUrl('/\\evil.com')).toBe(false);
    expect(isSafeUrl('/../../etc/passwd')).toBe(false);
    expect(isSafeUrl('/%2e%2e/etc/passwd')).toBe(false);
    expect(isSafeUrl('assets/..')).toBe(false);

    // Rejected control characters and malformed URLs
    expect(isSafeUrl('\u0000https://example.com')).toBe(false);
    expect(isSafeUrl('https://example.com/a\r\nSet-Cookie: x=1')).toBe(false);
    expect(isSafeUrl('https://example.com/a\u007fb')).toBe(false);
    expect(isSafeUrl('https://')).toBe(false);
    expect(isSafeUrl('https://:80')).toBe(false);
    expect(isSafeUrl('https://[invalid')).toBe(false);
    expect(isSafeUrl('https://example.com:99999/test')).toBe(false);
    expect(isSafeUrl('https:///evil.com')).toBe(false);
    expect(isSafeUrl('http:example.com')).toBe(false);
    expect(isSafeUrl('mailto:')).toBe(false);
    expect(isSafeUrl('mailto:not-an-email')).toBe(false);
    expect(isSafeUrl('tel:')).toBe(false);
    expect(isSafeUrl('tel:---')).toBe(false);
    expect(isSafeUrl('tel:javascript:alert(1)')).toBe(false);
  });

  it('stripSecrets preserves recursive redaction of all API keys, secrets, tokens, and prototype keys', () => {
    const payload = {
      name: 'Store',
      apiKey: 'sk-top',
      deepseekApiKey: 'sk-deepseek',
      authToken: 'tok-1',
      nested: {
        keystorePassword: 'kpw',
        keyPassword: 'pw',
        privateKey: 'priv',
        secretKey: 'sec',
        signingPassword: 'sign',
        safeValue: 'visible',
      },
      items: [
        { title: 'Item 1', apiKey: 'sk-item', authToken: 'tok-item' },
        { title: 'Item 2', deep: { secretKey: 'sec-deep', keep: 42 } },
      ],
    };

    const stripped = stripSecrets(payload);
    expect(stripped).toEqual({
      name: 'Store',
      nested: { safeValue: 'visible' },
      items: [
        { title: 'Item 1' },
        { title: 'Item 2', deep: { keep: 42 } },
      ],
    });
    const serialized = JSON.stringify(stripped);
    for (const secret of ['sk-top', 'sk-deepseek', 'tok-1', 'kpw', 'pw', 'priv', 'sec', 'sign', 'sk-item', 'tok-item', 'sec-deep']) {
      expect(serialized).not.toContain(secret);
    }
  });
});

describe('packages/core — template lockfile verification (verifyTemplateLock)', () => {
  function createVersionedRegistry(overrides: Record<string, { version?: string; dependencies?: string[]; requires?: string[] }> = {}): TemplateRegistry<string> {
    const registry = new TemplateRegistry<string>();
    const make = (
      id: string,
      name: string,
      category: 'Layout' | 'UI' | 'Business' | 'Visualization' | 'Data',
      aliases?: string[],
    ): TemplateDefinition<string> => {
      const ov = overrides[id] ?? {};
      return {
        manifest: {
          id,
          name,
          category,
          description: `${name} template`,
          version: ov.version ?? '1.0.0',
          platforms: ['web', 'android'],
          dependencies: ov.dependencies ?? ['react'],
          requires: ov.requires,
          aliases,
          isContainer: category === 'Layout',
          properties: {
            title: { type: 'string', label: 'Title', default: name },
          },
        },
        render: ({ instance }) => `${id}:${instance.id}`,
      };
    };

    registry.registerMany([
      make('layout.sidebar', 'Sidebar', 'Layout', ['navigation.sidebar']),
      make('layout.card', 'Card', 'Layout'),
      make('ui.button', 'Button', 'UI'),
      make('business.summary_card', 'Summary Card', 'Business', ['dashboard.summary']),
      make('chart.pie', 'Pie Chart', 'Visualization'),
    ]);
    return registry;
  }

  it('validates an untampered lockfile generated by generateTemplateLock() and preserves lockfile format', () => {
    const reg = createVersionedRegistry({
      'business.summary_card': { version: '1.2.0', requires: ['layout.card'] },
    });
    const exec = applyCommands(
      createEmptyProject({ id: 'proj-lock-valid', name: 'Lock Valid App' }),
      [
        { operation: 'ADD_TEMPLATE', templateId: 'layout.card', page: 'Dashboard', componentId: 'card_1' },
        { operation: 'ADD_TEMPLATE', templateId: 'ui.button', page: 'Dashboard', componentId: 'btn_1' },
        { operation: 'ADD_TEMPLATE', templateId: 'business.summary_card', page: 'Dashboard', componentId: 'sum_1' },
      ],
      reg,
    );
    expect(exec.ok).toBe(true);

    const lock = reg.generateTemplateLock(exec.project);
    // Backward-compatible TemplateLockFile shape
    expect(lock).toEqual({
      lockfileVersion: 1,
      projectId: 'proj-lock-valid',
      generatedAt: exec.project.updatedAt,
      templates: {
        'business.summary_card': {
          version: '1.2.0',
          category: 'Business',
          requires: ['layout.card'],
          dependencies: ['react'],
        },
        'layout.card': {
          version: '1.0.0',
          category: 'Layout',
          requires: [],
          dependencies: ['react'],
        },
        'ui.button': {
          version: '1.0.0',
          category: 'UI',
          requires: [],
          dependencies: ['react'],
        },
      },
    });

    const res = verifyTemplateLock(exec.project, lock, reg);
    expect(res).toEqual({
      valid: true,
      missing: [],
      versionMismatches: [],
      warnings: [],
    });
    expect(reg.verifyTemplateLock(exec.project, lock)).toEqual(res);
  });

  it('permits semver minor and patch updates within the same major version with warnings', () => {
    const regV10 = createVersionedRegistry({
      'ui.button': { version: '1.0.0' },
      'layout.card': { version: '1.1.0' },
    });
    const exec = applyCommands(
      createEmptyProject({ id: 'proj-semver-compat' }),
      [
        { operation: 'ADD_TEMPLATE', templateId: 'layout.card', page: 'Dashboard', componentId: 'card_1' },
        { operation: 'ADD_TEMPLATE', templateId: 'ui.button', page: 'Dashboard', componentId: 'btn_1' },
      ],
      regV10,
    );
    const lock = regV10.generateTemplateLock(exec.project);

    const regV1MinorPatch = createVersionedRegistry({
      'ui.button': { version: '1.0.4' },
      'layout.card': { version: '1.4.2' },
    });

    const res = verifyTemplateLock(exec.project, lock, regV1MinorPatch);
    expect(res.valid).toBe(true);
    expect(res.missing).toEqual([]);
    expect(res.versionMismatches).toEqual([]);
    expect(res.warnings).toHaveLength(2);
    expect(res.warnings.join('\n')).toContain('ui.button');
    expect(res.warnings.join('\n')).toContain('1.0.4');
    expect(res.warnings.join('\n')).toContain('layout.card');
    expect(res.warnings.join('\n')).toContain('1.4.2');
  });

  it('flags major-version drift and malformed semver strings as version mismatches', () => {
    const regV1 = createVersionedRegistry({
      'ui.button': { version: '1.2.0' },
      'chart.pie': { version: '2.1.0' },
    });
    const exec = applyCommands(
      createEmptyProject({ id: 'proj-major-drift' }),
      [
        { operation: 'ADD_TEMPLATE', templateId: 'ui.button', page: 'Dashboard', componentId: 'btn_1' },
        { operation: 'ADD_TEMPLATE', templateId: 'chart.pie', page: 'Dashboard', componentId: 'pie_1' },
      ],
      regV1,
    );
    const lock = regV1.generateTemplateLock(exec.project);

    const regDrifted = createVersionedRegistry({
      'ui.button': { version: '2.0.0' },
      'chart.pie': { version: '1.9.0' },
    });
    const res = verifyTemplateLock(exec.project, lock, regDrifted);
    expect(res.valid).toBe(false);
    expect(res.missing).toEqual([]);
    expect(res.versionMismatches).toEqual([
      { id: 'chart.pie', expected: '2.1.0', actual: '1.9.0' },
      { id: 'ui.button', expected: '1.2.0', actual: '2.0.0' },
    ]);

    // Malformed version in lockfile is rejected as mismatch
    const badSemverLock: TemplateLockFile = structuredClone(lock);
    badSemverLock.templates['ui.button'].version = 'not-a-semver';
    const badRes = verifyTemplateLock(exec.project, badSemverLock, regV1);
    expect(badRes.valid).toBe(false);
    expect(badRes.versionMismatches).toEqual([
      { id: 'ui.button', expected: 'not-a-semver', actual: '1.2.0' },
    ]);
  });

  it('detects missing lockfile entries and unknown template IDs in project or lockfile', () => {
    const reg = createVersionedRegistry();
    const step1 = applyCommands(
      createEmptyProject({ id: 'proj-missing' }),
      [{ operation: 'ADD_TEMPLATE', templateId: 'ui.button', page: 'Dashboard', componentId: 'btn_1' }],
      reg,
    );
    const lock = reg.generateTemplateLock(step1.project);

    // Add a new template to the project after lockfile creation (missing from lockfile)
    const step2 = applyCommands(
      step1.project,
      [{ operation: 'ADD_TEMPLATE', templateId: 'chart.pie', page: 'Dashboard', componentId: 'pie_1' }],
      reg,
    );
    const missingFromLock = verifyTemplateLock(step2.project, lock, reg);
    expect(missingFromLock.valid).toBe(false);
    expect(missingFromLock.missing).toEqual(['chart.pie']);

    // Unknown template referenced directly in project (missing from registry)
    const projectWithUnknown = structuredClone(step1.project);
    projectWithUnknown.pages[0].components.ghost_1 = {
      id: 'ghost_1',
      templateId: 'unknown.widget',
      templateVersion: '1.0.0',
      parentId: null,
      childIds: [],
      props: {},
      style: {},
      events: [],
    };
    const unknownInProject = verifyTemplateLock(projectWithUnknown, lock, reg);
    expect(unknownInProject.valid).toBe(false);
    expect(unknownInProject.missing).toEqual(['unknown.widget']);
    expect(unknownInProject.warnings.some((w) => w.includes('unknown.widget'))).toBe(true);

    // Unknown template injected into lockfile (missing from registry)
    const lockWithUnknown: TemplateLockFile = structuredClone(lock);
    lockWithUnknown.templates['phantom.widget'] = {
      version: '1.0.0',
      category: 'UI',
      requires: [],
      dependencies: ['react'],
    };
    const unknownInLock = verifyTemplateLock(step1.project, lockWithUnknown, reg);
    expect(unknownInLock.valid).toBe(false);
    expect(unknownInLock.missing).toEqual(['phantom.widget']);
    expect(unknownInLock.warnings.some((w) => w.includes('phantom.widget'))).toBe(true);
  });

  it('resolves template aliases in both project components and lockfile entries', () => {
    const reg = createVersionedRegistry({
      'layout.sidebar': { version: '1.0.0' },
      'business.summary_card': { version: '1.0.0' },
    });
    const project = createEmptyProject({ id: 'proj-aliases' });
    project.pages[0].components = {
      side_1: {
        id: 'side_1',
        templateId: 'navigation.sidebar',
        templateVersion: '1.0.0',
        parentId: null,
        childIds: [],
        props: {},
        style: {},
        events: [],
      },
      sum_1: {
        id: 'sum_1',
        templateId: 'dashboard.summary@1.0.0',
        templateVersion: '1.0.0',
        parentId: null,
        childIds: [],
        props: {},
        style: {},
        events: [],
      },
    };
    project.pages[0].rootComponentIds = ['side_1', 'sum_1'];

    // Case 1: canonical lockfile + aliased/version-suffixed project component IDs
    const canonicalLock = reg.generateTemplateLock(project);
    expect(Object.keys(canonicalLock.templates).sort()).toEqual(['business.summary_card', 'layout.sidebar']);
    const canonicalRes = verifyTemplateLock(project, canonicalLock, reg);
    expect(canonicalRes).toEqual({
      valid: true,
      missing: [],
      versionMismatches: [],
      warnings: [],
    });

    // Case 2: lockfile keyed by aliases resolves cleanly with alias normalization warning
    const aliasLock: TemplateLockFile = {
      lockfileVersion: 1,
      projectId: project.id,
      generatedAt: project.updatedAt,
      templates: {
        'navigation.sidebar': {
          version: '1.0.0',
          category: 'Layout',
          requires: [],
          dependencies: ['react'],
        },
        'dashboard.summary': {
          version: '1.0.0',
          category: 'Business',
          requires: [],
          dependencies: ['react'],
        },
      },
    };
    const aliasRes = verifyTemplateLock(project, aliasLock, reg);
    expect(aliasRes.valid).toBe(true);
    expect(aliasRes.missing).toEqual([]);
    expect(aliasRes.versionMismatches).toEqual([]);
    expect(aliasRes.warnings.some((w) => w.includes('navigation.sidebar') && w.includes('layout.sidebar'))).toBe(true);

    // Case 3: aliased lockfile entry with major-version drift is still caught under canonical ID
    const driftedAliasLock = structuredClone(aliasLock);
    driftedAliasLock.templates['navigation.sidebar'].version = '2.0.0';
    const driftedAliasRes = verifyTemplateLock(project, driftedAliasLock, reg);
    expect(driftedAliasRes.valid).toBe(false);
    expect(driftedAliasRes.versionMismatches).toEqual([
      { id: 'layout.sidebar', expected: '2.0.0', actual: '1.0.0' },
    ]);
  });

  it('detects tampered lockfile metadata, dependencies, category, requires, and prototype pollution', () => {
    const reg = createVersionedRegistry({
      'ui.button': { version: '1.0.0', dependencies: ['react'], requires: ['layout.card'] },
    });
    const exec = applyCommands(
      createEmptyProject({ id: 'proj-tamper' }),
      [
        { operation: 'ADD_TEMPLATE', templateId: 'layout.card', page: 'Dashboard', componentId: 'card_1' },
        { operation: 'ADD_TEMPLATE', templateId: 'ui.button', page: 'Dashboard', componentId: 'btn_1' },
      ],
      reg,
    );
    const lock = reg.generateTemplateLock(exec.project);

    // Tampered projectId
    const wrongProjectLock = { ...structuredClone(lock), projectId: 'other-project' };
    const wrongProjectRes = verifyTemplateLock(exec.project, wrongProjectLock, reg);
    expect(wrongProjectRes.valid).toBe(false);
    expect(wrongProjectRes.warnings.some((w) => w.includes('projectId'))).toBe(true);

    // Tampered lockfileVersion
    const wrongVersionLock = { ...structuredClone(lock), lockfileVersion: 2 as unknown as 1 };
    const wrongVersionRes = verifyTemplateLock(exec.project, wrongVersionLock, reg);
    expect(wrongVersionRes.valid).toBe(false);
    expect(wrongVersionRes.warnings.some((w) => w.includes('lockfileVersion'))).toBe(true);

    // Tampered category
    const badCatLock = structuredClone(lock);
    badCatLock.templates['ui.button'].category = 'Auth';
    const badCatRes = verifyTemplateLock(exec.project, badCatLock, reg);
    expect(badCatRes.valid).toBe(false);
    expect(badCatRes.warnings.some((w) => w.includes('category'))).toBe(true);

    // Tampered dependencies (unapproved package injection)
    const badDepLock = structuredClone(lock);
    badDepLock.templates['ui.button'].dependencies = ['react', 'malicious-backdoor'];
    const badDepRes = verifyTemplateLock(exec.project, badDepLock, reg);
    expect(badDepRes.valid).toBe(false);
    expect(badDepRes.warnings.some((w) => w.includes('malicious-backdoor') || w.includes('dependencies'))).toBe(true);

    // Tampered requires
    const badReqLock = structuredClone(lock);
    badReqLock.templates['ui.button'].requires = [];
    const badReqRes = verifyTemplateLock(exec.project, badReqLock, reg);
    expect(badReqRes.valid).toBe(false);
    expect(badReqRes.warnings.some((w) => w.includes('requires'))).toBe(true);

    // Prototype pollution payload is rejected
    const pollutedLock = JSON.parse(
      '{"lockfileVersion":1,"projectId":"proj-tamper","generatedAt":"2026-01-01T00:00:00.000Z","templates":{"__proto__":{"polluted":true}}}',
    ) as TemplateLockFile;
    expect(() => verifyTemplateLock(exec.project, pollutedLock, reg)).toThrow(/Forbidden prototype key/);
  });
});

describe('packages/core — relevant-template retriever determinism, alias boost & budget cap (T27)', () => {
  function makeTemplate(
    id: string,
    overrides: Partial<{
      name: string;
      category: any;
      description: string;
      tags: string[];
      aliases: string[];
      properties: Record<string, any>;
    }> = {},
  ): TemplateDefinition<string> {
    return {
      manifest: {
        id,
        name: overrides.name ?? id,
        category: overrides.category ?? 'UI',
        description: overrides.description ?? `Description for ${id}`,
        version: '1.0.0',
        platforms: ['web', 'android'],
        dependencies: ['react'],
        tags: overrides.tags,
        aliases: overrides.aliases,
        isContainer: (overrides.category ?? 'UI') === 'Layout',
        properties: overrides.properties ?? {
          label: { type: 'string', label: 'Label', default: 'Default' },
        },
      },
      render: () => id,
    };
  }

  it('breaks score ties deterministically by template ID ascending regardless of registration order', () => {
    const ids = [
      'custom.zeta',
      'custom.alpha',
      'custom.beta',
      'custom.alpha_2',
      'custom.alpha-1',
    ];
    const regForward = new TemplateRegistry<string>();
    const regReverse = new TemplateRegistry<string>();

    for (const id of ids) {
      regForward.register(
        makeTemplate(id, {
          name: 'Shared Widget',
          description: 'Identical widget description for tie testing',
          properties: {
            zProp: { type: 'string', label: 'Z', default: 'z' },
            aProp: { type: 'string', label: 'A', default: 'a' },
          },
        }),
      );
    }
    for (const id of [...ids].reverse()) {
      regReverse.register(
        makeTemplate(id, {
          name: 'Shared Widget',
          description: 'Identical widget description for tie testing',
          properties: {
            aProp: { type: 'string', label: 'A', default: 'a' },
            zProp: { type: 'string', label: 'Z', default: 'z' },
          },
        }),
      );
    }

    const resForward = retrieveRelevantTemplates('Add a shared widget', regForward, { maxResults: 10 });
    const resReverse = retrieveRelevantTemplates('Add a shared widget', regReverse, { maxResults: 10 });

    // Strict ASCII code-unit ascending order: '-' (45) < 'a' (97), 'a' (97) > '_' (95) -> wait:
    // Verify exact ASCII ascending order of tied IDs
    const expectedAsciiOrder = [...ids].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    expect(resForward.map((t) => t.id)).toEqual(expectedAsciiOrder);
    expect(resReverse).toEqual(resForward);

    // Repeated calls are 100% deterministic
    expect(JSON.stringify(retrieveRelevantTemplates('Add a shared widget', regForward, { maxResults: 10 }))).toBe(
      JSON.stringify(resForward),
    );
  });

  it('boosts exact template ID, exact alias, and tag matches ahead of generic candidates', () => {
    const reg = createTestRegistry();
    reg.registerMany([
      makeTemplate('auth.protected_section', {
        name: 'Protected Section',
        category: 'Auth',
        description: 'Restricts visibility to signed-in users',
        aliases: ['auth.gate', 'auth.guard'],
        tags: ['rbac', 'security'],
      }),
      makeTemplate('business.expense_tracker', {
        name: 'Expense Tracker',
        category: 'Business',
        description: 'Tracks daily expenses and categories',
        tags: ['budget', 'spending'],
      }),
      makeTemplate('project.starter_store', {
        name: 'Starter Store',
        category: 'CompleteProject',
        description: 'Complete starter project',
        aliases: ['starter.store'],
      }),
    ]);

    // Exact alias hit ("form.expense") boosts data.crud_form above business.expense_tracker & layout basics
    const aliasHit = retrieveRelevantTemplates('Add form.expense to capture entries', reg, { maxResults: 3 });
    expect(aliasHit[0].id).toBe('data.crud_form');

    // Case-insensitive + version-suffixed alias hit ("Auth.Gate@1.0.0") boosts auth.protected_section to #1
    const versionedAliasHit = retrieveRelevantTemplates('Wrap page with Auth.Gate@1.0.0', reg, { maxResults: 3 });
    expect(versionedAliasHit[0].id).toBe('auth.protected_section');

    // Exact canonical ID hit outranks exact alias hit when both appear in the same query
    const idVsAlias = retrieveRelevantTemplates('Combine chart.pie with navigation.sidebar', reg, { maxResults: 3 });
    expect(idVsAlias[0].id).toBe('chart.pie');
    expect(idVsAlias[1].id).toBe('layout.sidebar');

    // Tag match boosts matching template cleanly
    const tagHit = retrieveRelevantTemplates('Need rbac access control', reg, { maxResults: 3 });
    expect(tagHit[0].id).toBe('auth.protected_section');

    // CompleteProject manifests remain excluded even when explicitly named
    const excludedComplete = retrieveRelevantTemplates('project.starter_store starter.store', reg, { maxResults: 20 });
    expect(excludedComplete.some((t) => t.id === 'project.starter_store')).toBe(false);
  });

  it('falls back deterministically on empty or punctuation-only queries', () => {
    const reg = createTestRegistry();
    const emptyRes = retrieveRelevantTemplates('', reg, { maxResults: 10 });
    const whitespaceRes = retrieveRelevantTemplates('   \t\n  ', reg, { maxResults: 10 });
    const punctRes = retrieveRelevantTemplates('!!! ??? ---', reg, { maxResults: 10 });

    // Core layout/UI basics come first in ascending ID order, followed by remaining templates in ascending ID order
    expect(emptyRes.map((t) => t.id)).toEqual([
      'layout.card',
      'layout.sidebar',
      'ui.button',
      'business.summary_card',
      'chart.pie',
      'data.crud_form',
      'data.table',
    ]);
    expect(whitespaceRes).toEqual(emptyRes);
    expect(punctRes).toEqual(emptyRes);

    // Registry with no CORE_LAYOUT_BASICS still falls back cleanly by ID ascending
    const customReg = new TemplateRegistry<string>();
    customReg.registerMany([
      makeTemplate('z.panel'),
      makeTemplate('a.panel'),
      makeTemplate('m.panel'),
    ]);
    expect(retrieveRelevantTemplates('', customReg, { maxResults: 2 }).map((t) => t.id)).toEqual([
      'a.panel',
      'm.panel',
    ]);
  });

  it('enforces maxResults and maxPromptChars budget caps strictly and monotonically', () => {
    const reg = new TemplateRegistry<string>();
    for (let i = 1; i <= 8; i++) {
      reg.register(
        makeTemplate(`widget.item_${i}`, {
          name: `Widget ${i}`,
          description: `Detailed widget description ${'x'.repeat(80)} #${i}`,
          properties: {
            title: { type: 'string', label: 'Title', default: `Widget ${i}` },
            variant: { type: 'select', label: 'Variant', default: 'primary', options: ['primary', 'secondary'] },
          },
        }),
      );
    }

    // maxResults cap (both object options and backward-compatible numeric arg)
    expect(retrieveRelevantTemplates('widget', reg, { maxResults: 3 })).toHaveLength(3);
    expect(retrieveRelevantTemplates('widget', reg, 3)).toHaveLength(3);
    expect(retrieveRelevantTemplates('widget', reg, { maxResults: 0 })).toEqual([]);
    expect(retrieveRelevantTemplates('widget', reg, -2)).toEqual([]);

    // Measure serialized sizes for exact budget truncation assertions
    const full = retrieveRelevantTemplates('widget', reg, { maxResults: 8, maxPromptChars: 100_000 });
    expect(full).toHaveLength(8);
    const twoItemsBudget = JSON.stringify(full.slice(0, 2)).length;
    const threeItemsBudget = JSON.stringify(full.slice(0, 3)).length;

    // Exact budget for 2 items returns exactly 2 items
    const exactTwo = retrieveRelevantTemplates('widget', reg, { maxResults: 8, maxPromptChars: twoItemsBudget });
    expect(exactTwo).toEqual(full.slice(0, 2));
    expect(JSON.stringify(exactTwo).length).toBeLessThanOrEqual(twoItemsBudget);

    // Budget one char below 3 items still truncates cleanly to 2 items (strict prefix)
    const underThree = retrieveRelevantTemplates('widget', reg, { maxResults: 8, maxPromptChars: threeItemsBudget - 1 });
    expect(underThree).toEqual(full.slice(0, 2));
    expect(JSON.stringify(underThree).length).toBeLessThanOrEqual(threeItemsBudget - 1);

    // Budget at 3 items returns 3 items (monotonic prefix property)
    const exactThree = retrieveRelevantTemplates('widget', reg, { maxResults: 8, maxPromptChars: threeItemsBudget });
    expect(exactThree).toEqual(full.slice(0, 3));
    expect(JSON.stringify(exactThree).length).toBeLessThanOrEqual(threeItemsBudget);

    // Budget smaller than a single template returns empty list without violating budget
    const tiny = retrieveRelevantTemplates('widget', reg, { maxResults: 8, maxPromptChars: 20 });
    expect(tiny).toEqual([]);
    const zeroBudget = retrieveRelevantTemplates('widget', reg, { maxResults: 8, maxPromptChars: 0 });
    expect(zeroBudget).toEqual([]);
  });
});

describe('packages/core — Auth companion PBKDF2 constant-time verify & session revocation (T34)', () => {
  const assertSafeUserProfile = (profile: unknown) => {
    expect(profile).toBeTruthy();
    const record = profile as Record<string, unknown>;
    expect(Object.keys(record).sort()).toEqual(['createdAt', 'email', 'id', 'name', 'role']);
    for (const forbiddenKey of AUTH_COMPANION_SENSITIVE_PROFILE_KEYS) {
      expect(record[forbiddenKey]).toBeUndefined();
      expect(Object.prototype.hasOwnProperty.call(record, forbiddenKey)).toBe(false);
    }
  };

  it('verifies PBKDF2 passwords using crypto.timingSafeEqual on equal-length buffers and rejects invalid/malformed hashes safely', async () => {
    const spy = vi.spyOn(crypto, 'timingSafeEqual');
    try {
      const { saltHex, hashHex } = await hashPasswordPbkdf2('CorrectHorseBattery99!');
      expect(saltHex).toMatch(/^[0-9a-f]{32}$/);
      expect(hashHex).toMatch(/^[0-9a-f]{64}$/);

      // Matching password invokes crypto.timingSafeEqual with equal-length 32-byte buffers
      spy.mockClear();
      expect(await verifyPasswordPbkdf2('CorrectHorseBattery99!', saltHex, hashHex)).toBe(true);
      expect(spy).toHaveBeenCalledTimes(1);
      const [bufA, bufB] = spy.mock.calls[0];
      expect(bufA.byteLength).toBe(32);
      expect(bufB.byteLength).toBe(32);

      // Invalid password invokes crypto.timingSafeEqual on equal-length 32-byte buffers and returns false
      spy.mockClear();
      expect(await verifyPasswordPbkdf2('WrongHorseBattery99!', saltHex, hashHex)).toBe(false);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls[0][0].byteLength).toBe(32);
      expect(spy.mock.calls[0][1].byteLength).toBe(32);

      // Unequal length, empty, non-hex, or trailing garbage hashes return false without throwing RangeError
      spy.mockClear();
      expect(await verifyPasswordPbkdf2('CorrectHorseBattery99!', saltHex, hashHex.slice(0, 62))).toBe(false);
      expect(await verifyPasswordPbkdf2('CorrectHorseBattery99!', saltHex, `${hashHex}zz`)).toBe(false);
      expect(await verifyPasswordPbkdf2('CorrectHorseBattery99!', saltHex, '')).toBe(false);
      expect(await verifyPasswordPbkdf2('CorrectHorseBattery99!', 'not-hex', hashHex)).toBe(false);
      expect(spy).not.toHaveBeenCalled();

      // Direct buffer/hex helper invariants
      expect(await constantTimeEqualBytes(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2]))).toBe(false);
      expect(await constantTimeEqualBytes(new Uint8Array([]), new Uint8Array([]))).toBe(false);
      expect(await constantTimeEqualHex(hashHex, hashHex)).toBe(true);
      expect(await constantTimeEqualHex(hashHex, `${hashHex.slice(0, 63)}${hashHex.endsWith('0') ? '1' : '0'}`)).toBe(false);
      expect(await constantTimeEqualHex(`${hashHex}zz`, hashHex)).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });

  it('enforces explicit session expiresAt, rejects expired sessions on load/verify, and revokes tokens on logout', async () => {
    let nowMs = 1_700_000_000_000;
    const ttlMs = 60_000;
    const storage = new MemoryStorageAdapter();
    const auth = new LocalAuthEngine({
      namespace: 't34-sessions',
      storage,
      sessionTtlMs: ttlMs,
      now: () => nowMs,
    });

    expect(DEFAULT_LOCAL_AUTH_SESSION_TTL_MS).toBe(7 * 24 * 60 * 60 * 1000);

    const reg = await auth.register({
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      password: 'StrongPassword#2026',
    });
    expect(reg.ok).toBe(true);
    expect(typeof reg.token).toBe('string');
    expect(reg.expiresAt).toBe(nowMs + ttlMs);
    assertSafeUserProfile(reg.user);
    assertSafeUserProfile(auth.getCurrentUser());
    for (const u of auth.listUsers()) assertSafeUserProfile(u);

    const activeToken = reg.token!;
    const okCheck = await auth.verifySessionToken(`Bearer ${activeToken}`);
    expect(okCheck.ok).toBe(true);
    expect(okCheck.status).toBe(200);
    expect(okCheck.expiresAt).toBe(nowMs + ttlMs);
    assertSafeUserProfile(okCheck.user);

    // Advance clock to exact expiresAt boundary -> session expires and returns 401
    nowMs += ttlMs;
    expect(auth.getCurrentUser()).toBeNull();
    expect(auth.getCurrentSession()).toBeNull();
    const expiredCheck = await auth.verifySessionToken(activeToken);
    expect(expiredCheck.ok).toBe(false);
    expect(expiredCheck.status).toBe(401);

    // Reloading a persisted session whose expiresAt is in the past clears it on load
    const loginRes = await auth.login('ada@example.com', 'StrongPassword#2026');
    expect(loginRes.ok).toBe(true);
    expect(loginRes.expiresAt).toBe(nowMs + ttlMs);
    assertSafeUserProfile(loginRes.user);
    const persistedRaw = storage.getItem('tf_auth_t34-sessions_session');
    expect(persistedRaw).toBeTruthy();

    nowMs += ttlMs + 500;
    const reloadedExpired = new LocalAuthEngine({
      namespace: 't34-sessions',
      storage,
      sessionTtlMs: ttlMs,
      now: () => nowMs,
    });
    expect(reloadedExpired.getCurrentUser()).toBeNull();
    expect((await reloadedExpired.verifySessionToken(loginRes.token!)).status).toBe(401);

    // Invalid password fails login and does not establish a session
    const badPw = await reloadedExpired.login('ada@example.com', 'NotThePassword!');
    expect(badPw.ok).toBe(false);
    expect(badPw.user).toBeUndefined();
    expect(badPw.token).toBeUndefined();
    expect(reloadedExpired.getCurrentUser()).toBeNull();

    // Fresh login followed by logout revokes the session token and blocks replay
    const freshLogin = await reloadedExpired.login('ada@example.com', 'StrongPassword#2026');
    expect(freshLogin.ok).toBe(true);
    const freshToken = freshLogin.token!;
    const rawSessionBeforeLogout = storage.getItem('tf_auth_t34-sessions_session')!;
    expect(rawSessionBeforeLogout).toBeTruthy();
    expect((await reloadedExpired.verifySessionToken(freshToken)).status).toBe(200);

    reloadedExpired.logout();
    expect(reloadedExpired.getCurrentUser()).toBeNull();
    const afterLogout = await reloadedExpired.verifySessionToken(freshToken);
    expect(afterLogout.ok).toBe(false);
    expect(afterLogout.status).toBe(401);

    // Even if the revoked session payload is re-injected into storage, reload refuses it
    storage.setItem('tf_auth_t34-sessions_session', rawSessionBeforeLogout);
    const replayed = new LocalAuthEngine({
      namespace: 't34-sessions',
      storage,
      sessionTtlMs: ttlMs,
      now: () => nowMs,
    });
    expect(replayed.getCurrentUser()).toBeNull();
    expect((await replayed.verifySessionToken(freshToken)).status).toBe(401);
  });

  it('sanitizes user profile payloads and maps session expiration/revocation errors in AuthCompanion helpers', () => {
    const dirty = {
      id: 'usr_1',
      name: 'Grace Hopper',
      email: 'grace@example.com',
      role: 'admin',
      createdAt: '2026-01-01',
      salt: 'deadbeef',
      hash: 'cafebabe',
      saltHex: 'deadbeef',
      hashHex: 'cafebabe',
      password: 'plaintext-never-return',
      token: 'secret-token',
      tokenHash: 'secret-token-hash',
      token_hash: 'secret-token-hash-2',
      secret: 'top-secret',
    };
    const safe = sanitizeAuthUserProfile(dirty);
    assertSafeUserProfile(safe);
    expect(safe).toEqual({
      id: 'usr_1',
      name: 'Grace Hopper',
      email: 'grace@example.com',
      role: 'admin',
      createdAt: '2026-01-01',
    });

    expect(resolveAuthCompanionErrorField('Session expired.')).toBe('form');
    expect(resolveAuthCompanionErrorField('Session revoked.')).toBe('form');
    expect(resolveAuthCompanionErrorField('Not signed in.')).toBe('form');
    expect(resolveAuthCompanionErrorField('Invalid email or password.')).toBe('password');
    expect(resolveAuthCompanionErrorField('Enter a valid email address.')).toBe('email');
  });
});
