import { describe, expect, it } from 'vitest';
import {
  DataEngine,
  MemoryStorageAdapter,
  ProjectSchema,
  TemplateRegistry,
} from '@templateforge/core';
import {
  COMPLETE_PROJECT_TEMPLATES,
  createDefaultRegistry,
  createProjectFromCompleteTemplate,
} from '../src/index.js';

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
});
