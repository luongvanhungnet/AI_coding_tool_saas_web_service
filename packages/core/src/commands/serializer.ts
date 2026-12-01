import type { Command } from './schema.js';
import type { Project } from '../schema/project.js';

function quote(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function formatValue(val: unknown): string {
  if (typeof val === 'string') return quote(val);
  if (typeof val === 'number' || typeof val === 'boolean' || val === null) return String(val);
  return JSON.stringify(val);
}

export function commandToText(cmd: Command): string {
  switch (cmd.operation) {
    case 'SET_PRESENTATION':
      return 'LOOK ' + cmd.presentation;
    case 'SET_DEMO_PACK':
      return 'DEMO ' + cmd.packId + (cmd.products ? ' ' + JSON.stringify(cmd.products) : '');
    case 'START_PROJECT':
      return 'START ' + cmd.templateId + (cmd.name ? ' ' + quote(cmd.name) : '');
    case 'CREATE_APP':
      return `CREATE_APP ${quote(cmd.name)}`;
    case 'ADD_PAGE':
      return cmd.icon
        ? `ADD_PAGE ${quote(cmd.name)} ICON ${quote(cmd.icon)}`
        : `ADD_PAGE ${quote(cmd.name)}`;
    case 'REMOVE_PAGE':
      return `REMOVE_PAGE ${quote(cmd.page)}`;
    case 'RENAME_PAGE':
      return `RENAME_PAGE ${quote(cmd.page)} TO ${quote(cmd.newName)}`;
    case 'ADD_TEMPLATE': {
      const parts = [`ADD_TEMPLATE ${quote(cmd.templateId)} TO ${quote(cmd.page)}`];
      if (cmd.componentId) parts.push(`AS ${quote(cmd.componentId)}`);
      if (cmd.parentId) parts.push(`PARENT ${quote(cmd.parentId)}`);
      if (cmd.index !== undefined) parts.push(`INDEX ${cmd.index}`);
      if (cmd.props && Object.keys(cmd.props).length > 0) {
        parts.push(`WITH ${JSON.stringify(cmd.props)}`);
      }
      return parts.join(' ');
    }
    case 'REMOVE_TEMPLATE':
      return `REMOVE_TEMPLATE ${quote(cmd.componentId)}`;
    case 'MOVE_TEMPLATE': {
      const parts = [`MOVE_TEMPLATE ${quote(cmd.componentId)}`];
      if (cmd.targetPage) parts.push(`TO ${quote(cmd.targetPage)}`);
      if (cmd.targetParentId !== undefined) {
        parts.push(`PARENT ${cmd.targetParentId === null ? 'null' : quote(cmd.targetParentId)}`);
      }
      if (cmd.index !== undefined) parts.push(`INDEX ${cmd.index}`);
      return parts.join(' ');
    }
    case 'UPDATE_PROPERTY':
      return `UPDATE_PROPERTY ${quote(cmd.componentId)} ${cmd.property} ${formatValue(cmd.value)}`;
    case 'CONNECT_DATA': {
      const parts = [
        `CONNECT_DATA ${quote(cmd.componentId)} TO ${quote(cmd.dataBinding.collectionId || '')}`,
      ];
      if (cmd.dataBinding.field) parts.push(`FIELD ${quote(cmd.dataBinding.field)}`);
      if (cmd.dataBinding.aggregation) parts.push(`AGG ${quote(cmd.dataBinding.aggregation)}`);
      if (cmd.dataBinding.groupByField) parts.push(`GROUP_BY ${quote(cmd.dataBinding.groupByField)}`);
      return parts.join(' ');
    }
    case 'CONNECT_ACTION': {
      const first = cmd.actions[0];
      return `CONNECT_ACTION ${quote(cmd.componentId)} ON ${quote(cmd.event)} DO ${quote(first.type)} WITH ${JSON.stringify(first.params)}`;
    }
    case 'SET_THEME': {
      const lines: string[] = [];
      if (cmd.mode) lines.push(`SET_THEME ${quote(cmd.mode)}`);
      if (cmd.primaryColor) lines.push(`SET_PRIMARY_COLOR ${quote(cmd.primaryColor)}`);
      if (cmd.currency) lines.push(`SET_CURRENCY ${quote(cmd.currency)}`);
      if (
        cmd.accentColor ||
        cmd.backgroundColor ||
        cmd.surfaceColor ||
        cmd.textColor ||
        cmd.locale ||
        cmd.borderRadius !== undefined
      ) {
        const kv: string[] = [];
        if (cmd.accentColor) kv.push(`accentColor=${cmd.accentColor}`);
        if (cmd.backgroundColor) kv.push(`backgroundColor=${cmd.backgroundColor}`);
        if (cmd.surfaceColor) kv.push(`surfaceColor=${cmd.surfaceColor}`);
        if (cmd.textColor) kv.push(`textColor=${cmd.textColor}`);
        if (cmd.locale) kv.push(`locale=${cmd.locale}`);
        if (cmd.borderRadius !== undefined) kv.push(`borderRadius=${cmd.borderRadius}`);
        lines.push(`SET_THEME ${kv.join(' ')}`);
      }
      return lines.join('\n') || 'SET_THEME "light"';
    }
    case 'ENABLE_FEATURE':
      return `ENABLE ${quote(cmd.feature)}`;
    case 'DISABLE_FEATURE':
      return `DISABLE ${quote(cmd.feature)}`;
    case 'ADD_COLLECTION': {
      const lines = [`COLLECTION ${cmd.id} ${quote(cmd.name)}`];
      for (const f of cmd.fields) {
        if (f.name === 'id') continue;
        lines.push(`FIELD ${f.name} ${f.type}${f.required ? ' REQUIRED' : ''}`);
      }
      return lines.join('\n');
    }
    case 'SET_FIELD_OPTIONS':
      return 'OPTIONS ' + quote(cmd.collectionId + '.' + cmd.field) + ' ' + JSON.stringify(cmd.options);
    case 'SET_SEED':
      return 'SEED ' + quote(cmd.collectionId) + ' ' + JSON.stringify(cmd.records);
    case 'ADD_FIELD':
      return `# FIELD ${cmd.field.name} (${cmd.field.type}) on ${cmd.collectionId}`;
    case 'REMOVE_COLLECTION':
      return `REMOVE_COLLECTION ${quote(cmd.collectionId)}`;
  }
}

export function commandsToText(commands: Command[]): string {
  return commands.map(commandToText).join('\n');
}

export function projectToCommandText(project: Project): string {
  const lines: string[] = [];
  lines.push(`CREATE_APP ${quote(project.name)}`);
  lines.push(`SET_THEME ${quote(project.theme.mode)}`);
  lines.push(`SET_PRIMARY_COLOR ${quote(project.theme.primaryColor)}`);
  lines.push(`SET_CURRENCY ${quote(project.theme.currency)}`);
  if (project.presentation) lines.push('LOOK ' + project.presentation);
  if (project.demoPack && !project.collections.some(col => col.id === 'products')) lines.push('DEMO ' + project.demoPack);

  for (const feature of project.features) {
    lines.push(`ENABLE ${quote(feature)}`);
  }

  if (project.collections.length > 0) {
    lines.push('');
    for (const col of project.collections) {
      lines.push(`COLLECTION ${col.id} ${quote(col.name)}`);
      for (const f of col.fields) {
        if (f.name === 'id') continue;
        lines.push(`FIELD ${f.name} ${f.type}${f.required ? ' REQUIRED' : ''}`);
      }
      for (const f of col.fields) {
        if (f.type === 'select' && f.options?.length) {
          lines.push(commandToText({ operation: 'SET_FIELD_OPTIONS', collectionId: col.id, field: f.name, options: f.options }));
        }
      }
      if (project.demoPack && col.id === 'products') lines.push('DEMO ' + project.demoPack);
      if (col.seedData?.length) lines.push('SEED ' + quote(col.id) + ' ' + JSON.stringify(col.seedData));
    }
  }

  for (const page of project.pages) {
    lines.push('');
    lines.push(
      page.icon ? `ADD_PAGE ${quote(page.name)} ICON ${quote(page.icon)}` : `ADD_PAGE ${quote(page.name)}`,
    );

    const visit = (compId: string, parentId: string | null) => {
      const comp = page.components[compId];
      if (!comp) return;
      const parts = [`ADD_TEMPLATE ${quote(comp.templateId)} TO ${quote(page.name)} AS ${quote(comp.id)}`];
      if (parentId) parts.push(`PARENT ${quote(parentId)}`);
      if (Object.keys(comp.props).length > 0) {
        parts.push(`WITH ${JSON.stringify(comp.props)}`);
      }
      lines.push(parts.join(' '));
      if (comp.dataBinding?.collectionId) {
        const dbParts = [`CONNECT_DATA ${quote(comp.id)} TO ${quote(comp.dataBinding.collectionId)}`];
        if (cmdHasValue(comp.dataBinding.field)) dbParts.push(`FIELD ${quote(comp.dataBinding.field!)}`);
        if (cmdHasValue(comp.dataBinding.aggregation)) dbParts.push(`AGG ${quote(comp.dataBinding.aggregation!)}`);
        if (cmdHasValue(comp.dataBinding.groupByField)) dbParts.push(`GROUP_BY ${quote(comp.dataBinding.groupByField!)}`);
        lines.push(dbParts.join(' '));
      }
      for (const ev of comp.events) {
        for (const act of ev.actions) {
          lines.push(
            `CONNECT_ACTION ${quote(comp.id)} ON ${quote(ev.event)} DO ${quote(act.type)} WITH ${JSON.stringify(act.params)}`,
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

function cmdHasValue(v: string | undefined): boolean {
  return typeof v === 'string' && v.length > 0;
}
