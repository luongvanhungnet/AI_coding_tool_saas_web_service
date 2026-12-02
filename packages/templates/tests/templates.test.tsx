import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
  type Project,
} from '@templateforge/core';
import {
  COMPLETE_PROJECT_TEMPLATES,
  createDefaultRegistry,
  createProjectFromCompleteTemplate,
  FALLBACK_ICON,
  ICON_MAP,
  renderLucideIcon,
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
