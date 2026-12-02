import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  applyCommands,
  assertSafeObject,
  createEmptyProject,
  CURRENT_SCHEMA_VERSION,
  DataEngine,
  formatCommandMarkdown,
  lintCommandScript,
  MemoryStorageAdapter,
  migrateProject,
  parseCommandScript,
  ProjectSchema,
  serializeProjectToCommands,
  stripSecrets,
  TemplateRegistry,
  type ComponentInstance,
  type DataCollection,
  type Project,
  type PropertyFieldType,
} from '@templateforge/core';
import {
  AppRuntimeProvider,
  COMPLETE_PROJECT_TEMPLATES,
  createDefaultRegistry,
  createProjectFromCompleteTemplate,
  defaultRegistry,
  FALLBACK_ICON,
  ICON_MAP,
  PageRenderer,
  renderLucideIcon,
  TemplateNodeRenderer,
} from '../src/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../..');
const TEMPLATES_SRC_DIR = path.resolve(__dirname, '../src');
const EXAMPLES_DIR = path.resolve(REPO_ROOT, 'examples');

function collectSourceFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectSourceFiles(full, acc);
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      acc.push(full);
    }
  }
  return acc;
}

function collectProjectIcons(project: Project, target: Set<string>): void {
  for (const page of project.pages) {
    if (page.icon) target.add(page.icon);
    for (const comp of Object.values(page.components)) {
      if (typeof comp.props.icon === 'string' && comp.props.icon.trim()) {
        target.add(comp.props.icon.trim());
      }
      if (comp.templateId === 'ui.icon' && typeof comp.props.name === 'string' && comp.props.name.trim()) {
        target.add(comp.props.name.trim());
      }
    }
  }
}

describe('packages/templates — centralized template library', () => {
  it('registers all 100 templates across all 10 categories with valid schemas and defaults', () => {
    const registry = createDefaultRegistry();
    const all = registry.listManifests();

    expect(all.length).toBe(100);
    expect(registry.listByCategory('Layout')).toHaveLength(12);
    expect(registry.listByCategory('UI')).toHaveLength(15);
    expect(registry.listByCategory('Data')).toHaveLength(13);
    expect(registry.listByCategory('Business')).toHaveLength(10);
    expect(registry.listByCategory('Visualization')).toHaveLength(4);
    expect(registry.listByCategory('Action')).toHaveLength(12);
    expect(registry.listByCategory('Device')).toHaveLength(5);
    expect(registry.listByCategory('Auth')).toHaveLength(4);
    expect(registry.listByCategory('Ecommerce')).toHaveLength(10);
    expect(registry.listByCategory('CompleteProject')).toHaveLength(15);

    // Every template's default props must pass its own property validation
    for (const manifest of all) {
      const defaults = registry.getDefaultProps(manifest.id);
      const check = registry.validateProps(manifest.id, defaults);
      expect(check.valid, `${manifest.id}: ${check.errors.join(', ')}`).toBe(true);
    }

    // Alias lookup works cleanly
    expect(registry.resolveId('navigation.sidebar')).toBe('layout.sidebar');
    expect(registry.resolveId('dashboard.summary')).toBe('business.summary_card');
    expect(registry.resolveId('form.expense')).toBe('data.crud_form');
    expect(registry.resolveId('ui.login')).toBe('auth.login_form');
    expect(registry.resolveId('ecommerce.cart')).toBe('ecom.cart_panel');
  });

  it('builds all 15 complete project templates exclusively from registered reusable templates', () => {
    const registry = createDefaultRegistry();

    for (const meta of COMPLETE_PROJECT_TEMPLATES) {
      const project = createProjectFromCompleteTemplate(meta.id, `My ${meta.name}`);
      const parsed = ProjectSchema.safeParse(project);
      expect(parsed.success, `${meta.id} failed ProjectSchema`).toBe(true);
      expect(project.name).toBe(`My ${meta.name}`);

      // Verify every component in every page uses a registered non-CompleteProject template
      let totalComponents = 0;
      for (const page of project.pages) {
        for (const comp of Object.values(page.components)) {
          totalComponents += 1;
          expect(registry.has(comp.templateId)).toBe(true);
          expect(registry.getManifest(comp.templateId)?.category).not.toBe('CompleteProject');
        }
      }
      expect(totalComponents).toBeGreaterThan(3);
    }
  });

  it('verifies Expense Manager calculations and CSV export integration', () => {
    const project = createProjectFromCompleteTemplate('project.expense_manager');
    const engine = new DataEngine({
      collections: project.collections,
      namespace: 'exp-integration-test',
      storage: new MemoryStorageAdapter(),
    });

    // Seed data sum: 48.5 + 32 + 24 + 18.75 = 123.25
    expect(engine.aggregate('expenses', 'amount', 'sum')).toBeCloseTo(123.25, 2);

    // Add a new expense
    const created = engine.createRecord('expenses', {
      title: 'Flight Ticket',
      amount: 200,
      category: 'Transport',
      date: '2026-11-22',
    });
    expect(created.ok).toBe(true);
    expect(engine.aggregate('expenses', 'amount', 'sum')).toBeCloseTo(323.25, 2);

    const grouped = engine.groupAggregate('expenses', 'category', 'amount', 'sum');
    expect(grouped.find((g) => g.label === 'Transport')?.value).toBe(232);

    const csv = engine.exportCsv('expenses');
    expect(csv).toContain('Flight Ticket');
    expect(csv).toContain('Team Lunch');
  });

  it('supports adding a brand-new template to registry dynamically', () => {
    const registry = createDefaultRegistry() as TemplateRegistry<any>;
    registry.register({
      manifest: {
        id: 'business.invoice_badge',
        name: 'Invoice Badge',
        category: 'Business',
        description: 'Custom test extension template',
        version: '1.0.0',
        platforms: ['web', 'android'],
        dependencies: ['react'],
        properties: { status: { type: 'string', label: 'Status', default: 'Paid' } },
      },
      render: () => null,
    });
    expect(registry.has('business.invoice_badge')).toBe(true);
    expect(registry.listManifests().length).toBe(101);
  });

  it('replaces wildcard lucide-react import with explicit ICON_MAP covering all templates and examples', () => {
    const helpersSource = fs.readFileSync(path.join(TEMPLATES_SRC_DIR, 'runtime/helpers.tsx'), 'utf8');
    expect(helpersSource).not.toMatch(/import\s+\*\s+as\s+\w+\s+from\s+['"]lucide-react['"]/);

    const referencedIcons = new Set<string>();

    // 1. Hardcoded icon literals inside packages/templates/src
    for (const file of collectSourceFiles(TEMPLATES_SRC_DIR)) {
      const text = fs.readFileSync(file, 'utf8');
      for (const match of text.matchAll(/renderLucideIcon\([^)]*['"]([A-Za-z0-9]+)['"]/g)) {
        referencedIcons.add(match[1]);
      }
      for (const match of text.matchAll(/\bicon:\s*['"]([A-Za-z0-9]+)['"]/g)) {
        referencedIcons.add(match[1]);
      }
    }

    // 2. All 100 template manifests' default icon props
    const registry = createDefaultRegistry();
    for (const manifest of registry.listManifests()) {
      for (const [key, schema] of Object.entries(manifest.properties)) {
        if ((schema.type === 'icon' || key === 'icon') && typeof schema.default === 'string' && schema.default.trim()) {
          referencedIcons.add(schema.default.trim());
        }
      }
    }

    // 3. Default blank project and all complete project starter templates
    collectProjectIcons(createEmptyProject({ name: 'Blank' }), referencedIcons);
    for (const meta of COMPLETE_PROJECT_TEMPLATES) {
      if (meta.icon) referencedIcons.add(meta.icon);
      const project = createProjectFromCompleteTemplate(meta.id);
      collectProjectIcons(project, referencedIcons);
    }

    // 4. All examples/*.dsl.md compiled projects
    for (const file of fs.readdirSync(EXAMPLES_DIR)) {
      if (!file.endsWith('.dsl.md')) continue;
      const content = fs.readFileSync(path.join(EXAMPLES_DIR, file), 'utf8');
      const parsed = parseCommandScript(content);
      expect(parsed.valid, `Failed to parse ${file}: ${parsed.errors.map((e) => e.message).join('; ')}`).toBe(true);
      const result = applyCommands(createEmptyProject({ name: file }), parsed.commands, registry);
      expect(result.ok, `Failed to apply ${file}: ${result.errors.map((e) => e.message).join('; ')}`).toBe(true);
      collectProjectIcons(result.project, referencedIcons);
    }

    expect(referencedIcons.size).toBeGreaterThanOrEqual(60);

    // Every referenced icon must exist explicitly in ICON_MAP and render an <svg>
    const missingIcons: string[] = [];
    for (const iconName of referencedIcons) {
      if (!Object.prototype.hasOwnProperty.call(ICON_MAP, iconName)) {
        missingIcons.push(iconName);
        continue;
      }
      const markup = renderToStaticMarkup(renderLucideIcon(iconName, 20, 'test-icon'));
      expect(markup, `Icon "${iconName}" did not render an <svg>`).toContain('<svg');
      expect(markup).toContain('test-icon');
    }
    expect(missingIcons, `Missing icons in ICON_MAP: ${missingIcons.join(', ')}`).toEqual([]);

    // Fallback icon must safely render for unknown names, prototype keys, and empty values
    expect(FALLBACK_ICON).toBeDefined();
    const fallbackMarkup = renderToStaticMarkup(renderLucideIcon('NonExistentIcon999', 18));
    expect(fallbackMarkup).toContain('<svg');
    expect(renderToStaticMarkup(renderLucideIcon('toString', 18))).toBe(fallbackMarkup);
    expect(renderToStaticMarkup(renderLucideIcon('constructor', 18))).toBe(fallbackMarkup);
    expect(renderToStaticMarkup(renderLucideIcon('__proto__', 18))).toBe(fallbackMarkup);
    expect(renderToStaticMarkup(renderLucideIcon('', 18))).toContain('<svg');
    expect(renderToStaticMarkup(renderLucideIcon(undefined, 18))).toContain('<svg');
  });
});

const VALID_EDITOR_TYPES = new Set<PropertyFieldType>([
  'string',
  'textarea',
  'number',
  'boolean',
  'color',
  'select',
  'icon',
  'collection',
  'field',
  'page',
  'action',
  'json',
]);

function buildRenderFixtureCollections(): DataCollection[] {
  return [
    {
      id: 'expenses',
      name: 'Expenses',
      fields: [
        { name: 'id', label: 'ID', type: 'string' },
        { name: 'title', label: 'Title', type: 'string', required: true },
        { name: 'amount', label: 'Amount', type: 'number', required: true },
        { name: 'category', label: 'Category', type: 'select', options: ['Food', 'Transport', 'Utilities'] },
        { name: 'date', label: 'Date', type: 'date' },
      ],
      seedData: [
        { id: 'exp_1', title: 'Team Lunch', amount: 48.5, category: 'Food', date: '2026-11-01' },
        { id: 'exp_2', title: 'Metro Pass', amount: 32, category: 'Transport', date: '2026-11-02' },
      ],
    },
    {
      id: 'incomes',
      name: 'Incomes',
      fields: [
        { name: 'id', label: 'ID', type: 'string' },
        { name: 'title', label: 'Source', type: 'string', required: true },
        { name: 'amount', label: 'Amount', type: 'number', required: true },
        { name: 'category', label: 'Category', type: 'string' },
        { name: 'date', label: 'Date', type: 'date' },
      ],
      seedData: [{ id: 'inc_1', title: 'Consulting Retainer', amount: 1200, category: 'Revenue', date: '2026-11-01' }],
    },
    {
      id: 'products',
      name: 'Products',
      fields: [
        { name: 'id', label: 'ID', type: 'string' },
        { name: 'name', label: 'Name', type: 'string', required: true },
        { name: 'sku', label: 'SKU', type: 'string' },
        { name: 'category', label: 'Category', type: 'select', options: ['Gear', 'Apparel'] },
        { name: 'price', label: 'Price', type: 'number', required: true },
        { name: 'stock', label: 'Stock', type: 'number' },
        { name: 'quantity', label: 'Quantity', type: 'number' },
        { name: 'description', label: 'Description', type: 'string' },
      ],
      seedData: [
        {
          id: 'prod_1',
          name: 'Mechanical Keyboard',
          sku: 'KB-01',
          category: 'Gear',
          price: 129,
          stock: 8,
          quantity: 8,
          description: 'Compact tactile wireless keyboard.',
        },
      ],
    },
    {
      id: 'customers',
      name: 'Customers',
      fields: [
        { name: 'id', label: 'ID', type: 'string' },
        { name: 'name', label: 'Name', type: 'string', required: true },
        { name: 'email', label: 'Email', type: 'string' },
        { name: 'phone', label: 'Phone', type: 'string' },
        { name: 'status', label: 'Status', type: 'string' },
      ],
      seedData: [{ id: 'cust_1', name: 'Alice Nguyen', email: 'alice@example.com', phone: '555-0100', status: 'Active' }],
    },
    {
      id: 'tasks',
      name: 'Tasks',
      fields: [
        { name: 'id', label: 'ID', type: 'string' },
        { name: 'title', label: 'Title', type: 'string', required: true },
        { name: 'completed', label: 'Completed', type: 'boolean' },
        { name: 'priority', label: 'Priority', type: 'string' },
      ],
      seedData: [{ id: 'task_1', title: 'Ship parity audit', completed: false, priority: 'High' }],
    },
    {
      id: 'categories',
      name: 'Categories',
      fields: [
        { name: 'id', label: 'ID', type: 'string' },
        { name: 'name', label: 'Name', type: 'string', required: true },
      ],
      seedData: [{ id: 'cat_1', name: 'Operations' }],
    },
    {
      id: 'transactions',
      name: 'Transactions',
      fields: [
        { name: 'id', label: 'ID', type: 'string' },
        { name: 'title', label: 'Title', type: 'string', required: true },
        { name: 'amount', label: 'Amount', type: 'number', required: true },
        { name: 'type', label: 'Type', type: 'string' },
        { name: 'category', label: 'Category', type: 'string' },
        { name: 'date', label: 'Date', type: 'date' },
      ],
      seedData: [{ id: 'tx_1', title: 'Invoice #104', amount: 450, type: 'income', category: 'Sales', date: '2026-11-01' }],
    },
    {
      id: 'orders',
      name: 'Orders',
      fields: [
        { name: 'id', label: 'ID', type: 'string' },
        { name: 'orderNumber', label: 'Order #', type: 'string' },
        { name: 'customerName', label: 'Customer', type: 'string' },
        { name: 'itemsSummary', label: 'Items', type: 'string' },
        { name: 'shippingAddress', label: 'Address', type: 'string' },
        { name: 'total', label: 'Total', type: 'number' },
        { name: 'status', label: 'Status', type: 'string' },
        { name: 'createdAt', label: 'Created', type: 'date' },
      ],
      seedData: [
        {
          id: 'ord_1',
          orderNumber: 'ORD-1001',
          customerName: 'Alice Nguyen',
          itemsSummary: '1x Mechanical Keyboard',
          shippingAddress: '100 Main St',
          total: 129,
          status: 'Paid',
          createdAt: '2026-11-01',
        },
      ],
    },
    {
      id: 'coupons',
      name: 'Coupons',
      fields: [
        { name: 'id', label: 'ID', type: 'string' },
        { name: 'code', label: 'Code', type: 'string' },
        { name: 'type', label: 'Type', type: 'string' },
        { name: 'value', label: 'Value', type: 'number' },
        { name: 'minOrder', label: 'Min Order', type: 'number' },
        { name: 'active', label: 'Active', type: 'boolean' },
      ],
      seedData: [{ id: 'cpn_1', code: 'SAVE10', type: 'percent', value: 10, minOrder: 0, active: true }],
    },
    {
      id: 'reviews',
      name: 'Reviews',
      fields: [
        { name: 'id', label: 'ID', type: 'string' },
        { name: 'productId', label: 'Product ID', type: 'string' },
        { name: 'author', label: 'Author', type: 'string' },
        { name: 'rating', label: 'Rating', type: 'number' },
        { name: 'comment', label: 'Comment', type: 'string' },
        { name: 'createdAt', label: 'Date', type: 'date' },
      ],
      seedData: [
        {
          id: 'rev_1',
          productId: 'prod_1',
          author: 'Alice',
          rating: 5,
          comment: 'Great build quality!',
          createdAt: '2026-11-01',
        },
      ],
    },
  ];
}

function buildRenderFixtureProject(templateId: string, props: Record<string, unknown>, isContainer: boolean): Project {
  const base = createEmptyProject({ id: `smoke-${templateId.replace(/[^a-z0-9]/gi, '-')}`, name: 'Template Smoke App' });
  const compId = 'target_comp';
  const childId = 'child_text';
  const targetInstance: ComponentInstance = {
    id: compId,
    templateId,
    templateVersion: '1.0.0',
    parentId: null,
    childIds: isContainer ? [childId] : [],
    props,
    style: {},
    events: [],
  };
  const components: Record<string, ComponentInstance> = { [compId]: targetInstance };
  if (isContainer) {
    components[childId] = {
      id: childId,
      templateId: 'ui.text',
      templateVersion: '1.0.0',
      parentId: compId,
      childIds: [],
      props: { content: 'Container child content', variableKey: '', muted: false },
      style: {},
      events: [],
    };
  }

  return ProjectSchema.parse({
    ...base,
    collections: buildRenderFixtureCollections(),
    pages: [
      {
        id: 'page_1',
        name: 'Dashboard',
        slug: 'dashboard',
        icon: 'LayoutDashboard',
        rootComponentIds: [compId],
        components,
      },
      {
        id: 'page_2',
        name: 'Storefront',
        slug: 'storefront',
        icon: 'Store',
        rootComponentIds: [],
        components: {},
      },
      {
        id: 'page_3',
        name: 'Product Details',
        slug: 'product-details',
        icon: 'Package',
        rootComponentIds: [],
        components: {},
      },
      {
        id: 'page_4',
        name: 'Cart & Checkout',
        slug: 'cart-checkout',
        icon: 'ShoppingCart',
        rootComponentIds: [],
        components: {},
      },
    ],
  });
}

const NON_COMPLETE_PROJECT_MANIFESTS = defaultRegistry
  .listManifests()
  .filter((manifest) => manifest.category !== 'CompleteProject');

describe('packages/templates — 100-template render & propsSchema smoke suite', () => {
  it('covers all non-CompleteProject templates while keeping total template count >= 100', () => {
    expect(defaultRegistry.listManifests().length).toBeGreaterThanOrEqual(100);
    expect(NON_COMPLETE_PROJECT_MANIFESTS.length).toBe(85);
  });

  it.each(NON_COMPLETE_PROJECT_MANIFESTS.map((m) => [m.id, m.category, m] as const))(
    'validates propsSchema and renders %s (%s) inside AppRuntimeProvider without error',
    (templateId, _category, manifest) => {
      // 1. Validate every property schema has a valid editor type, non-empty label, and valid default
      for (const [propKey, schema] of Object.entries(manifest.properties)) {
        expect(
          VALID_EDITOR_TYPES.has(schema.type),
          `${templateId}.${propKey} has invalid editor type "${String(schema.type)}"`,
        ).toBe(true);
        expect(
          typeof schema.label === 'string' && schema.label.trim().length > 0,
          `${templateId}.${propKey} is missing a label`,
        ).toBe(true);
        expect(
          schema.default !== undefined,
          `${templateId}.${propKey} is missing a default value`,
        ).toBe(true);

        if (schema.type === 'select') {
          expect(
            Array.isArray(schema.options) && schema.options.length > 0,
            `${templateId}.${propKey} select prop must declare non-empty options`,
          ).toBe(true);
          expect(
            schema.options,
            `${templateId}.${propKey} default "${String(schema.default)}" must be in options`,
          ).toContain(schema.default);
        } else if (schema.type === 'number') {
          expect(typeof schema.default, `${templateId}.${propKey} default must be a number`).toBe('number');
          expect(Number.isFinite(schema.default as number)).toBe(true);
        } else if (schema.type === 'boolean') {
          expect(typeof schema.default, `${templateId}.${propKey} default must be a boolean`).toBe('boolean');
        } else if (schema.type !== 'json' && schema.type !== 'action') {
          expect(typeof schema.default, `${templateId}.${propKey} default must be a string`).toBe('string');
        }
      }

      const defaults = defaultRegistry.getDefaultProps(templateId);
      const validation = defaultRegistry.validateProps(templateId, defaults);
      expect(validation.valid, `${templateId} default props failed validation: ${validation.errors.join('; ')}`).toBe(
        true,
      );

      // 2. Render template inside AppRuntimeProvider via renderToStaticMarkup
      const project = buildRenderFixtureProject(templateId, defaults, Boolean(manifest.isContainer));
      const markup = renderToStaticMarkup(
        React.createElement(
          AppRuntimeProvider,
          {
            project,
            namespace: `smoke-${templateId}`,
            storage: new MemoryStorageAdapter(),
            // layout.modal intentionally returns null when closed at runtime, and renders its dialog frame in design mode
            isDesignMode: templateId === 'layout.modal',
          },
          React.createElement(TemplateNodeRenderer, {
            page: project.pages[0],
            componentId: 'target_comp',
            registry: defaultRegistry,
          }),
        ),
      );

      expect(markup.trim().length, `${templateId} rendered empty markup`).toBeGreaterThan(0);
      expect(markup).not.toContain('Unknown template:');
    },
  );
});

function normalizeProjectForRoundTrip(project: Project): Record<string, unknown> {
  const clone = JSON.parse(JSON.stringify(project)) as Record<string, unknown>;
  delete clone.id;
  delete clone.createdAt;
  delete clone.updatedAt;
  return clone;
}

describe('packages/templates — CompleteProject (15 presets) schema & DSL lint suite', () => {
  it('registers all 15 unique CompleteProject presets with valid metadata and icons', () => {
    expect(COMPLETE_PROJECT_TEMPLATES).toHaveLength(15);

    const registeredComplete = defaultRegistry.listByCategory('CompleteProject');
    expect(registeredComplete).toHaveLength(15);

    const presetIds = COMPLETE_PROJECT_TEMPLATES.map((meta) => meta.id);
    const registeredIds = registeredComplete.map((def) => def.manifest.id);
    expect(new Set(presetIds).size).toBe(15);
    expect(registeredIds).toEqual(presetIds);

    for (const meta of COMPLETE_PROJECT_TEMPLATES) {
      expect(meta.id).toMatch(/^project\.[a-z0-9_]+$/);
      expect(meta.name.trim().length).toBeGreaterThan(0);
      expect(meta.description.trim().length).toBeGreaterThan(0);
      expect(Object.prototype.hasOwnProperty.call(ICON_MAP, meta.icon), `${meta.id} icon "${meta.icon}" missing from ICON_MAP`).toBe(true);
    }
  });

  it.each(COMPLETE_PROJECT_TEMPLATES.map((meta) => [meta.id, meta.name, meta] as const))(
    'validates %s (%s) through ProjectSchema, migrateProject, stripSecrets, refs, and DSL lint',
    (presetId, _presetName, meta) => {
      const registry = createDefaultRegistry();
      const rawProject = createProjectFromCompleteTemplate(presetId);

      // 1. ProjectSchema.parse() & safe object checks
      expect(() => assertSafeObject(rawProject, presetId)).not.toThrow();
      const parsed = ProjectSchema.parse(rawProject);
      expect(parsed.pages.length).toBeGreaterThanOrEqual(1);
      expect(parsed.description.trim().length).toBeGreaterThan(0);

      // Registry buildProject, manifest props, and preview card render parity
      const def = registry.get(presetId);
      expect(def?.buildProject).toBeDefined();
      const presetDefaults = registry.getDefaultProps(presetId);
      expect(registry.validateProps(presetId, presetDefaults).valid).toBe(true);
      const fromRegistry = ProjectSchema.parse(def!.buildProject!(`Custom ${meta.name}`));
      expect(fromRegistry.name).toBe(`Custom ${meta.name}`);
      const cardProject = buildRenderFixtureProject(presetId, presetDefaults, false);
      const cardMarkup = renderToStaticMarkup(
        React.createElement(
          AppRuntimeProvider,
          {
            project: cardProject,
            namespace: `preset-card-${presetId}`,
            storage: new MemoryStorageAdapter(),
          },
          React.createElement(TemplateNodeRenderer, {
            page: cardProject.pages[0],
            componentId: 'target_comp',
            registry,
          }),
        ),
      );
      expect(cardMarkup).toContain(meta.name.replace(/&/g, '&amp;'));
      expect(cardMarkup).not.toContain('Unknown template:');

      // 2. migrateProject() passes cleanly with zero warnings and idempotent output
      const migrated = migrateProject(parsed);
      expect(migrated.migratedFrom).toBe(CURRENT_SCHEMA_VERSION);
      expect(migrated.migratedTo).toBe(CURRENT_SCHEMA_VERSION);
      expect(migrated.warnings, `${presetId} produced migration warnings`).toEqual([]);
      expect(migrated.project).toEqual(parsed);

      // 3. stripSecrets() leaves preset intact (no secret or forbidden keys present)
      const stripped = stripSecrets(parsed);
      expect(stripped).toEqual(parsed);
      expect(() => ProjectSchema.parse(stripped)).not.toThrow();

      // 4. Page, collection, field, component tree & prop reference integrity
      const collectionMap = new Map(parsed.collections.map((c) => [c.id, c]));
      const pageIdentifiers = new Set<string>();
      const seenPageIds = new Set<string>();
      const seenPageNames = new Set<string>();
      const seenPageSlugs = new Set<string>();

      for (const page of parsed.pages) {
        expect(seenPageIds.has(page.id), `${presetId} duplicate page id "${page.id}"`).toBe(false);
        expect(seenPageNames.has(page.name.toLowerCase()), `${presetId} duplicate page name "${page.name}"`).toBe(false);
        expect(seenPageSlugs.has(page.slug), `${presetId} duplicate page slug "${page.slug}"`).toBe(false);
        seenPageIds.add(page.id);
        seenPageNames.add(page.name.toLowerCase());
        seenPageSlugs.add(page.slug);
        pageIdentifiers.add(page.id);
        pageIdentifiers.add(page.name.toLowerCase());
        pageIdentifiers.add(page.slug);
      }

      // Seed data IDs must be unique and every seed record must pass DataEngine.validateRecord()
      const dataEngine = new DataEngine({
        collections: parsed.collections,
        namespace: `seed-check-${presetId}`,
        storage: new MemoryStorageAdapter(),
      });
      for (const col of parsed.collections) {
        const seedIds = new Set<string>();
        for (const row of col.seedData) {
          if (typeof row.id === 'string') {
            expect(seedIds.has(row.id), `${presetId}.${col.id} duplicate seed id "${row.id}"`).toBe(false);
            seedIds.add(row.id);
          }
          const validation = dataEngine.validateRecord(col.id, row);
          expect(
            validation.valid,
            `${presetId}.${col.id} seed record "${String(row.id ?? '')}" failed validation: ${validation.errors.join('; ')}`,
          ).toBe(true);
        }
      }

      const globalCompIds = new Set<string>();
      for (const page of parsed.pages) {
        const reachable = new Set<string>();
        const visit = (compId: string, expectedParent: string | null) => {
          expect(reachable.has(compId), `${presetId}.${page.name} cycle detected at "${compId}"`).toBe(false);
          const comp = page.components[compId];
          expect(comp, `${presetId}.${page.name} missing component "${compId}"`).toBeDefined();
          expect(comp.id).toBe(compId);
          expect(comp.parentId, `${presetId}.${page.name}.${compId} parentId mismatch`).toBe(expectedParent);
          reachable.add(compId);

          if (comp.childIds.length > 0) {
            const manifest = registry.getManifest(comp.templateId);
            expect(
              manifest?.isContainer,
              `${presetId}.${page.name}.${compId} (${comp.templateId}) has children but isContainer is falsy`,
            ).toBe(true);
            for (const childId of comp.childIds) {
              visit(childId, compId);
            }
          }
        };

        for (const rootId of page.rootComponentIds) {
          visit(rootId, null);
        }

        const allPageCompIds = Object.keys(page.components);
        expect(reachable.size, `${presetId}.${page.name} has orphan components`).toBe(allPageCompIds.length);

        for (const comp of Object.values(page.components)) {
          expect(globalCompIds.has(comp.id), `${presetId} duplicate component id "${comp.id}" across pages`).toBe(false);
          globalCompIds.add(comp.id);

          expect(registry.has(comp.templateId), `${presetId} unknown template "${comp.templateId}"`).toBe(true);
          const manifest = registry.getManifest(comp.templateId)!;
          expect(manifest.category).not.toBe('CompleteProject');
          expect(parsed.templateVersions[comp.templateId]).toBe(comp.templateVersion);

          if (comp.dataBinding?.collectionId) {
            expect(
              collectionMap.has(comp.dataBinding.collectionId),
              `${presetId}.${page.name}.${comp.id}.dataBinding references unknown collection "${comp.dataBinding.collectionId}"`,
            ).toBe(true);
          }

          const propCheck = registry.validateProps(comp.templateId, comp.props);
          expect(
            propCheck.valid,
            `${presetId}.${page.name}.${comp.id} (${comp.templateId}) invalid props: ${propCheck.errors.join('; ')}`,
          ).toBe(true);

          const compCollectionId =
            typeof comp.props.collectionId === 'string' && comp.props.collectionId.trim()
              ? comp.props.collectionId.trim()
              : undefined;

          for (const [propKey, propSchema] of Object.entries(manifest.properties)) {
            const rawVal = comp.props[propKey];
            if (typeof rawVal !== 'string' || !rawVal.trim()) continue;
            const val = rawVal.trim();

            if (propSchema.type === 'collection') {
              expect(
                collectionMap.has(val),
                `${presetId}.${page.name}.${comp.id}.${propKey} references unknown collection "${val}"`,
              ).toBe(true);
            } else if (propSchema.type === 'field' && compCollectionId) {
              const col = collectionMap.get(compCollectionId);
              expect(col, `${presetId}.${page.name}.${comp.id} missing collection "${compCollectionId}"`).toBeDefined();
              const fieldNames = new Set(col!.fields.map((f) => f.name));
              expect(
                fieldNames.has(val),
                `${presetId}.${page.name}.${comp.id}.${propKey} references unknown field "${val}" on collection "${compCollectionId}"`,
              ).toBe(true);
            } else if (propSchema.type === 'page') {
              expect(
                pageIdentifiers.has(val) || pageIdentifiers.has(val.toLowerCase()),
                `${presetId}.${page.name}.${comp.id}.${propKey} references unknown page "${val}"`,
              ).toBe(true);
            }
          }
        }
      }

      // 5. serializeProjectToCommands() -> lintCommandScript() with zero errors/warnings
      const script = serializeProjectToCommands(parsed, registry);
      expect(script.trim().length).toBeGreaterThan(0);

      const lint = lintCommandScript(script, registry as TemplateRegistry<unknown>);
      expect(
        lint.errors,
        `${presetId} DSL lint errors: ${lint.errors.map((e) => `[L${e.line} ${e.code}] ${e.message}`).join('; ')}`,
      ).toEqual([]);
      expect(lint.warnings, `${presetId} DSL lint warnings`).toEqual([]);
      expect(lint.valid).toBe(true);

      const markdownScript = formatCommandMarkdown(script, parsed.name);
      const mdLint = lintCommandScript(markdownScript, registry as TemplateRegistry<unknown>);
      expect(mdLint.valid).toBe(true);
      expect(mdLint.errors).toEqual([]);
      expect(mdLint.warnings).toEqual([]);

      // START <presetId> shorthand also lints and compiles cleanly
      const startScript = `START ${presetId} "${meta.name}"`;
      const startLint = lintCommandScript(startScript, registry as TemplateRegistry<unknown>);
      expect(startLint.valid, `${presetId} START lint errors: ${startLint.errors.map((e) => e.message).join('; ')}`).toBe(true);
      expect(startLint.errors).toEqual([]);
      const startParsed = parseCommandScript(startScript);
      expect(startParsed.valid).toBe(true);
      const startApplied = applyCommands(createEmptyProject(), startParsed.commands, registry);
      expect(startApplied.ok, `${presetId} START apply errors: ${startApplied.errors.map((e) => e.message).join('; ')}`).toBe(true);
      expect(() => ProjectSchema.parse(startApplied.project)).not.toThrow();

      // Template lockfile generated for this preset verifies with zero warnings
      const lockfile = registry.generateTemplateLock(parsed);
      const lockCheck = registry.verifyTemplateLock(parsed, lockfile);
      expect(lockCheck.valid, `${presetId} lockfile failed: ${lockCheck.warnings.join('; ')}`).toBe(true);
      expect(lockCheck.missing).toEqual([]);
      expect(lockCheck.versionMismatches).toEqual([]);
      expect(lockCheck.warnings).toEqual([]);

      // 6. Round-trip parse -> applyCommands -> deterministic re-serialization
      const parsedScript = parseCommandScript(script);
      expect(parsedScript.valid, `${presetId} DSL parse errors: ${parsedScript.errors.map((e) => e.message).join('; ')}`).toBe(true);
      expect(parsedScript.errors).toEqual([]);

      const applied = applyCommands(createEmptyProject(), parsedScript.commands, registry);
      expect(applied.ok, `${presetId} DSL apply errors: ${applied.errors.map((e) => e.message).join('; ')}`).toBe(true);
      expect(applied.errors).toEqual([]);

      const roundTripped = ProjectSchema.parse(applied.project);
      expect(normalizeProjectForRoundTrip(roundTripped)).toEqual(normalizeProjectForRoundTrip(parsed));
      expect(serializeProjectToCommands(roundTripped, registry)).toBe(script);

      // 7. Every page renders cleanly inside AppRuntimeProvider without unknown template errors
      for (const page of parsed.pages) {
        const html = renderToStaticMarkup(
          React.createElement(
            AppRuntimeProvider,
            {
              project: parsed,
              namespace: `complete-${presetId}-${page.id}`,
              storage: new MemoryStorageAdapter(),
            },
            React.createElement(PageRenderer, {
              page,
              registry,
            }),
          ),
        );
        expect(html.trim().length, `${presetId}.${page.name} rendered empty markup`).toBeGreaterThan(0);
        expect(html).not.toContain('Unknown template:');
      }
    },
  );
});
