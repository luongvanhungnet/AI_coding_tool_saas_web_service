import type { Command } from './schema.js';
import type { DataBinding, FieldDefinition, Project } from '../schema/project.js';
import { stripSecrets } from '../security/validators.js';

function quote(value: string): string {
  return `"${value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t')}"`;
}

function sortDeep(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(sortDeep);
  const src = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(src).sort()) {
    if (src[key] !== undefined) {
      sorted[key] = sortDeep(src[key]);
    }
  }
  return sorted;
}

function stableStringify(value: unknown): string {
  return JSON.stringify(sortDeep(value));
}

function formatValue(val: unknown): string {
  if (typeof val === 'string') return quote(val);
  if (typeof val === 'number' || typeof val === 'boolean' || val === null) return String(val);
  return stableStringify(val);
}

function formatThemeKv(key: string, value: string | number): string {
  const str = String(value);
  return /[\s"']/.test(str) ? quote(`${key}=${str}`) : `${key}=${str}`;
}

function isDefaultIdField(f: FieldDefinition): boolean {
  return (
    f.name === 'id' &&
    f.label === 'ID' &&
    f.type === 'string' &&
    f.required === true &&
    f.min === undefined &&
    f.max === undefined &&
    f.minLength === undefined &&
    f.maxLength === undefined &&
    f.options === undefined &&
    f.relationCollection === undefined &&
    f.relationDisplayField === undefined &&
    f.defaultValue === undefined
  );
}

function formatFieldLine(f: FieldDefinition, collectionId?: string): string {
  const defaultLabel = f.name.charAt(0).toUpperCase() + f.name.slice(1);
  const parts = [`FIELD ${f.name} ${f.type}`];
  if (f.required === true) parts.push('REQUIRED');
  if (f.label && f.label !== defaultLabel) parts.push(`LABEL ${quote(f.label)}`);

  const extra: Record<string, unknown> = {};
  if (f.required === false) extra.required = false;
  if (f.min !== undefined) extra.min = f.min;
  if (f.max !== undefined) extra.max = f.max;
  if (f.minLength !== undefined) extra.minLength = f.minLength;
  if (f.maxLength !== undefined) extra.maxLength = f.maxLength;
  if (f.relationCollection !== undefined) extra.relationCollection = f.relationCollection;
  if (f.relationDisplayField !== undefined) extra.relationDisplayField = f.relationDisplayField;
  if (f.defaultValue !== undefined) extra.defaultValue = f.defaultValue;

  if (Object.keys(extra).length > 0) {
    parts.push(`WITH ${stableStringify(extra)}`);
  }
  if (collectionId) {
    parts.push(`ON ${collectionId}`);
  }
  return parts.join(' ');
}

function formatDataBindingLine(componentId: string, binding: DataBinding): string {
  const parts = [`CONNECT_DATA ${quote(componentId)} TO ${quote(binding.collectionId || '')}`];
  if (cmdHasValue(binding.field)) parts.push(`FIELD ${quote(binding.field!)}`);
  if (cmdHasValue(binding.aggregation)) parts.push(`AGG ${quote(binding.aggregation!)}`);
  if (cmdHasValue(binding.groupByField)) parts.push(`GROUP_BY ${quote(binding.groupByField!)}`);
  const filter: Record<string, unknown> = {};
  if (cmdHasValue(binding.filterField)) filter.filterField = binding.filterField;
  if (cmdHasValue(binding.filterOperator)) filter.filterOperator = binding.filterOperator;
  if (binding.filterValue !== undefined) filter.filterValue = binding.filterValue;
  if (Object.keys(filter).length > 0) {
    parts.push(`FILTER ${stableStringify(filter)}`);
  }
  return parts.join(' ');
}

export function commandToText(cmd: Command): string {
  const safeCmd = stripSecrets(cmd);
  switch (safeCmd.operation) {
    case 'SET_PRESENTATION':
      return 'LOOK ' + safeCmd.presentation;
    case 'SET_DEMO_PACK':
      return 'DEMO ' + safeCmd.packId + (safeCmd.products ? ' ' + stableStringify(safeCmd.products) : '');
    case 'START_PROJECT':
      return 'START ' + safeCmd.templateId + (safeCmd.name ? ' ' + quote(safeCmd.name) : '');
    case 'CREATE_APP': {
      const parts = [`CREATE_APP ${quote(safeCmd.name)}`];
      if (safeCmd.description !== undefined) parts.push(`DESCRIPTION ${quote(safeCmd.description)}`);
      if (safeCmd.currency) parts.push(`CURRENCY ${quote(safeCmd.currency)}`);
      return parts.join(' ');
    }
    case 'ADD_PAGE': {
      const parts = [`ADD_PAGE ${quote(safeCmd.name)}`];
      if (safeCmd.icon) parts.push(`ICON ${quote(safeCmd.icon)}`);
      if (safeCmd.pageId) parts.push(`AS ${quote(safeCmd.pageId)}`);
      return parts.join(' ');
    }
    case 'REMOVE_PAGE':
      return `REMOVE_PAGE ${quote(safeCmd.page)}`;
    case 'RENAME_PAGE':
      return `RENAME_PAGE ${quote(safeCmd.page)} TO ${quote(safeCmd.newName)}`;
    case 'ADD_TEMPLATE': {
      const parts = [`ADD_TEMPLATE ${quote(safeCmd.templateId)} TO ${quote(safeCmd.page)}`];
      if (safeCmd.componentId) parts.push(`AS ${quote(safeCmd.componentId)}`);
      if (safeCmd.parentId) parts.push(`PARENT ${quote(safeCmd.parentId)}`);
      if (safeCmd.index !== undefined) parts.push(`INDEX ${safeCmd.index}`);
      if (safeCmd.props && Object.keys(safeCmd.props).length > 0) {
        parts.push(`WITH ${stableStringify(safeCmd.props)}`);
      }
      return parts.join(' ');
    }
    case 'REMOVE_TEMPLATE':
      return `REMOVE_TEMPLATE ${quote(safeCmd.componentId)}`;
    case 'MOVE_TEMPLATE': {
      const parts = [`MOVE_TEMPLATE ${quote(safeCmd.componentId)}`];
      if (safeCmd.targetPage) parts.push(`TO ${quote(safeCmd.targetPage)}`);
      if (safeCmd.targetParentId !== undefined) {
        parts.push(`PARENT ${safeCmd.targetParentId === null ? 'null' : quote(safeCmd.targetParentId)}`);
      }
      if (safeCmd.index !== undefined) parts.push(`INDEX ${safeCmd.index}`);
      return parts.join(' ');
    }
    case 'UPDATE_PROPERTY':
      return `UPDATE_PROPERTY ${quote(safeCmd.componentId)} ${safeCmd.property} ${formatValue(safeCmd.value)}`;
    case 'CONNECT_DATA':
      return formatDataBindingLine(safeCmd.componentId, safeCmd.dataBinding);
    case 'CONNECT_ACTION': {
      const first = safeCmd.actions[0];
      return `CONNECT_ACTION ${quote(safeCmd.componentId)} ON ${quote(safeCmd.event)} DO ${quote(first.type)} WITH ${stableStringify(first.params)}`;
    }
    case 'SET_THEME': {
      const lines: string[] = [];
      if (safeCmd.mode) lines.push(`SET_THEME ${quote(safeCmd.mode)}`);
      if (safeCmd.primaryColor) lines.push(`SET_PRIMARY_COLOR ${quote(safeCmd.primaryColor)}`);
      if (safeCmd.currency) lines.push(`SET_CURRENCY ${quote(safeCmd.currency)}`);
      if (
        safeCmd.accentColor ||
        safeCmd.backgroundColor ||
        safeCmd.surfaceColor ||
        safeCmd.textColor ||
        safeCmd.locale ||
        safeCmd.borderRadius !== undefined
      ) {
        const kv: string[] = [];
        if (safeCmd.accentColor) kv.push(formatThemeKv('accentColor', safeCmd.accentColor));
        if (safeCmd.backgroundColor) kv.push(formatThemeKv('backgroundColor', safeCmd.backgroundColor));
        if (safeCmd.surfaceColor) kv.push(formatThemeKv('surfaceColor', safeCmd.surfaceColor));
        if (safeCmd.textColor) kv.push(formatThemeKv('textColor', safeCmd.textColor));
        if (safeCmd.locale) kv.push(formatThemeKv('locale', safeCmd.locale));
        if (safeCmd.borderRadius !== undefined) kv.push(`borderRadius=${safeCmd.borderRadius}`);
        lines.push(`SET_THEME ${kv.join(' ')}`);
      }
      return lines.join('\n') || 'SET_THEME "light"';
    }
    case 'ENABLE_FEATURE':
      return `ENABLE ${quote(safeCmd.feature)}`;
    case 'DISABLE_FEATURE':
      return `DISABLE ${quote(safeCmd.feature)}`;
    case 'ADD_COLLECTION': {
      const lines = [`COLLECTION ${safeCmd.id} ${quote(safeCmd.name)}`];
      for (const f of safeCmd.fields) {
        if (f.name === 'id' && isDefaultIdField(f)) continue;
        lines.push(formatFieldLine(f));
      }
      return lines.join('\n');
    }
    case 'SET_FIELD_OPTIONS':
      return 'OPTIONS ' + quote(safeCmd.collectionId + '.' + safeCmd.field) + ' ' + stableStringify(safeCmd.options);
    case 'SET_SEED':
      return 'SEED ' + quote(safeCmd.collectionId) + ' ' + stableStringify(safeCmd.records);
    case 'ADD_FIELD':
      return formatFieldLine(safeCmd.field, safeCmd.collectionId);
    case 'REMOVE_COLLECTION':
      return `REMOVE_COLLECTION ${quote(safeCmd.collectionId)}`;
  }
}

export function commandsToText(commands: Command[]): string {
  return commands.map(commandToText).join('\n');
}

export function projectToCommandText(
  project: Project,
  registry?: { resolveId(id: string): string | undefined },
): string {
  const safeProject = stripSecrets(project);
  const lines: string[] = [];
  lines.push(
    safeProject.description !== undefined
      ? `CREATE_APP ${quote(safeProject.name)} DESCRIPTION ${quote(safeProject.description)}`
      : `CREATE_APP ${quote(safeProject.name)}`,
  );
  lines.push(`SET_THEME ${quote(safeProject.theme.mode)}`);
  lines.push(`SET_PRIMARY_COLOR ${quote(safeProject.theme.primaryColor)}`);
  lines.push(`SET_CURRENCY ${quote(safeProject.theme.currency)}`);
  const themeKv: string[] = [];
  if (safeProject.theme.accentColor) themeKv.push(formatThemeKv('accentColor', safeProject.theme.accentColor));
  if (safeProject.theme.backgroundColor) themeKv.push(formatThemeKv('backgroundColor', safeProject.theme.backgroundColor));
  if (safeProject.theme.surfaceColor) themeKv.push(formatThemeKv('surfaceColor', safeProject.theme.surfaceColor));
  if (safeProject.theme.textColor) themeKv.push(formatThemeKv('textColor', safeProject.theme.textColor));
  if (safeProject.theme.locale) themeKv.push(formatThemeKv('locale', safeProject.theme.locale));
  if (safeProject.theme.borderRadius !== undefined) themeKv.push(`borderRadius=${safeProject.theme.borderRadius}`);
  if (themeKv.length > 0) {
    lines.push(`SET_THEME ${themeKv.join(' ')}`);
  }

  if (safeProject.presentation) lines.push('LOOK ' + safeProject.presentation);
  // Emit DEMO before COLLECTION products so demoPack is recorded without mutating or validating seedData.
  if (safeProject.demoPack) lines.push('DEMO ' + safeProject.demoPack);

  if (!safeProject.features.includes('local_storage')) {
    lines.push('DISABLE "local_storage"');
  }
  const seenFeatures = new Set<string>();
  for (const feature of safeProject.features) {
    if (seenFeatures.has(feature)) continue;
    seenFeatures.add(feature);
    lines.push(`ENABLE ${quote(feature)}`);
  }

  if (safeProject.collections.length > 0) {
    lines.push('');
    for (const col of safeProject.collections) {
      lines.push(`COLLECTION ${col.id} ${quote(col.name)}`);
      for (const f of col.fields) {
        if (f.name === 'id' && isDefaultIdField(f)) continue;
        lines.push(formatFieldLine(f));
      }
      for (const f of col.fields) {
        if (f.type === 'select' && f.options?.length) {
          lines.push(
            commandToText({
              operation: 'SET_FIELD_OPTIONS',
              collectionId: col.id,
              field: f.name,
              options: f.options,
            }),
          );
        }
      }
      if (col.seedData?.length) {
        lines.push(`SEED ${quote(col.id)} ${stableStringify(col.seedData)}`);
      }
    }
  }

  // CREATE_APP seeds a default "Dashboard" page; rename it to match the first page when needed.
  const firstPage = safeProject.pages[0];
  if (firstPage && firstPage.name !== 'Dashboard') {
    lines.push('');
    lines.push(`RENAME_PAGE "Dashboard" TO ${quote(firstPage.name)}`);
  }

  for (const page of safeProject.pages) {
    lines.push('');
    lines.push(
      page.icon ? `ADD_PAGE ${quote(page.name)} ICON ${quote(page.icon)}` : `ADD_PAGE ${quote(page.name)}`,
    );

    const visit = (compId: string, parentId: string | null) => {
      const comp = page.components[compId];
      if (!comp) return;
      const canonicalTemplateId = registry?.resolveId(comp.templateId) ?? comp.templateId;
      const parts = [`ADD_TEMPLATE ${quote(canonicalTemplateId)} TO ${quote(page.name)} AS ${quote(comp.id)}`];
      if (parentId) parts.push(`PARENT ${quote(parentId)}`);
      if (Object.keys(comp.props).length > 0) {
        parts.push(`WITH ${stableStringify(comp.props)}`);
      }
      lines.push(parts.join(' '));
      if (comp.style && Object.keys(comp.style).length > 0) {
        lines.push(`UPDATE_PROPERTY ${quote(comp.id)} style ${stableStringify(comp.style)}`);
      }
      if (comp.visibility) {
        lines.push(`UPDATE_PROPERTY ${quote(comp.id)} visibility ${stableStringify(comp.visibility)}`);
      }
      if (comp.validation && comp.validation.length > 0) {
        lines.push(`UPDATE_PROPERTY ${quote(comp.id)} validation ${stableStringify(comp.validation)}`);
      }
      if (comp.dataBinding?.collectionId) {
        lines.push(formatDataBindingLine(comp.id, comp.dataBinding));
      }
      for (const ev of comp.events) {
        for (const act of ev.actions) {
          lines.push(
            `CONNECT_ACTION ${quote(comp.id)} ON ${quote(ev.event)} DO ${quote(act.type)} WITH ${stableStringify(act.params)}`,
          );
        }
      }
      for (const childId of comp.childIds) {
        visit(childId, comp.id);
      }
    };

    for (const rootId of page.rootComponentIds) {
      visit(rootId, null);
    }
  }

  return lines.join('\n');
}

export const serializeProjectToCommands = projectToCommandText;

function cmdHasValue(v: string | undefined): boolean {
  return typeof v === 'string' && v.length > 0;
}
