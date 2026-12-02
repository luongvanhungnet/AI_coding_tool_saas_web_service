import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  applyCommands,
  createEmptyProject,
  DataEngine,
  MemoryStorageAdapter,
  parseCommandScript,
  ProjectSchema,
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

  it('builds all 5 complete project templates exclusively from registered reusable templates', () => {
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
