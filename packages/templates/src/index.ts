import React from 'react';
import { ComponentInstance, Page, TemplateRegistry } from '@templateforge/core';
import { layoutTemplates } from './templates/layout.js';
import { uiTemplates } from './templates/ui.js';
import { dataTemplates } from './templates/data.js';
import { businessTemplates } from './templates/business.js';
import { visualizationTemplates } from './templates/charts.js';
import { actionTemplates } from './templates/actions.js';
import { deviceTemplates } from './templates/device.js';
import { authTemplates } from './templates/auth.js';
import { ecommerceTemplates } from './templates/ecommerce.js';
import { createCompleteProjectDefinitions, COMPLETE_PROJECT_TEMPLATES } from './projects/completeProjects.js';
import { AuthCompanion, authRootRange } from './runtime/AuthCompanion.js';
import { useAppRuntime } from './runtime/AppRuntimeProvider.js';

export * from './runtime/AppRuntimeProvider.js';
export * from './runtime/helpers.js';
export * from './projects/completeProjects.js';

export function createDefaultRegistry(): TemplateRegistry<React.ReactNode> {
  const registry = new TemplateRegistry<React.ReactNode>();
  registry.registerMany(layoutTemplates);
  registry.registerMany(uiTemplates);
  registry.registerMany(dataTemplates);
  registry.registerMany(businessTemplates);
  registry.registerMany(visualizationTemplates);
  registry.registerMany(actionTemplates);
  registry.registerMany(deviceTemplates);
  registry.registerMany(authTemplates);
  registry.registerMany(ecommerceTemplates);
  registry.registerMany(createCompleteProjectDefinitions(registry));
  return registry;
}

export const defaultRegistry = createDefaultRegistry();

export interface TemplateNodeRendererProps {
  page: Page;
  componentId: string;
  registry?: TemplateRegistry<React.ReactNode>;
  renderWrapper?: (instance: ComponentInstance, content: React.ReactNode) => React.ReactNode;
}

export const TemplateNodeRenderer: React.FC<TemplateNodeRendererProps> = ({
  page,
  componentId,
  registry = defaultRegistry,
  renderWrapper,
}) => {
  const { runtime } = useAppRuntime();
  const instance = page.components[componentId];
  if (!instance) return null;

  const def = registry.get(instance.templateId);
  if (!def) {
    return React.createElement(
      'div',
      { className: 'border border-red-300 bg-red-50 text-red-700 rounded-lg p-3 text-xs' },
      `Unknown template: ${instance.templateId}`,
    );
  }

  const children =
    instance.childIds.length > 0
      ? React.createElement(
          React.Fragment,
          null,
          instance.childIds.map((childId) =>
            React.createElement(TemplateNodeRenderer, {
              key: childId,
              page,
              componentId: childId,
              registry,
              renderWrapper,
            }),
          ),
        )
      : undefined;

  const rendered = def.render({ instance, runtime, children });
  return React.createElement(
    React.Fragment,
    null,
    renderWrapper ? renderWrapper(instance, rendered) : rendered,
  );
};

export interface PageRendererProps {
  page: Page;
  registry?: TemplateRegistry<React.ReactNode>;
  renderWrapper?: (instance: ComponentInstance, content: React.ReactNode) => React.ReactNode;
}

export const PageRenderer: React.FC<PageRendererProps> = ({
  page,
  registry = defaultRegistry,
  renderWrapper,
}) => {
  const { runtime } = useAppRuntime();
  const renderRoot = (rootId: string) => React.createElement(TemplateNodeRenderer, {
    key: rootId, page, componentId: rootId, registry, renderWrapper,
  });
  const forms = authRootRange(page.rootComponentIds, page.components);
  const roots = forms ? [
    ...page.rootComponentIds.slice(0, forms[0]).map(renderRoot),
    React.createElement(AuthCompanion, {
      key: page.id + '-auth-companion', scope: runtime.project.id, asset: '/demo-media/auth-shadow-companion.png',
      children: page.rootComponentIds.slice(forms[0], forms[1] + 1).map(renderRoot),
    }),
    ...page.rootComponentIds.slice(forms[1] + 1).map(renderRoot),
  ] : page.rootComponentIds.map(renderRoot);
  return React.createElement('div', { className: 'flex flex-col gap-4 w-full' }, roots);
};

export function createProjectFromCompleteTemplate(
  templateId: string,
  customName?: string,
) {
  const meta = COMPLETE_PROJECT_TEMPLATES.find((m) => m.id === templateId);
  if (!meta) {
    throw new Error(`Unknown complete project template "${templateId}".`);
  }
  return meta.build(defaultRegistry, customName);
}
