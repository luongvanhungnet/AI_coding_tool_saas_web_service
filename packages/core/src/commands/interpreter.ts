import { DEMO_PACKS } from '../demo/catalog.js';
import { Command, CommandSchema } from './schema.js';
import { DataEngine } from '../data/store.js';
import { commandToText } from './serializer.js';
import {
  ComponentInstance,
  ComponentStyleSchema,
  createEmptyProject,
  getDarkThemeDefaults,
  getLightThemeDefaults,
  Page,
  Project,
  ProjectSchema,
  SimpleConditionSchema,
  ValidationRuleSchema,
} from '../schema/project.js';
import type { TemplateRegistry } from '../registry/registry.js';
import {
  assertSafeObject,
  deepClone,
  isSafeIdentifier,
  sanitizeText,
  slugify,
} from '../security/validators.js';
import { z } from 'zod';

export interface InterpreterIssue {
  index: number;
  operation: string;
  message: string;
}

export interface ExecutionResult {
  ok: boolean;
  project: Project;
  appliedCommands: Command[];
  summary: string[];
  errors: InterpreterIssue[];
  rolledBack: boolean;
}

function findPage(project: Project, pageIdOrName: string): Page | undefined {
  const lower = pageIdOrName.toLowerCase();
  return project.pages.find(
    (p) => p.id === pageIdOrName || p.name.toLowerCase() === lower || p.slug === lower,
  );
}

function findComponentLocation<RenderResult>(
  project: Project,
  componentIdOrTemplate: string,
  registry?: TemplateRegistry<RenderResult>,
): { page: Page; component: ComponentInstance } | undefined {
  for (const page of project.pages) {
    const component = page.components[componentIdOrTemplate];
    if (component) {
      return { page, component };
    }
  }
  const canonicalTarget = registry?.resolveId(componentIdOrTemplate) || componentIdOrTemplate;
  const suffixTarget = componentIdOrTemplate.includes('.')
    ? componentIdOrTemplate
    : `.${componentIdOrTemplate}`;
  for (const page of project.pages) {
    for (const comp of Object.values(page.components)) {
      if (
        comp.templateId === canonicalTarget ||
        comp.templateId === componentIdOrTemplate ||
        comp.templateId.endsWith(suffixTarget)
      ) {
        return { page, component: comp };
      }
    }
  }
  return undefined;
}

function generateStableComponentId(project: Project, templateId: string): string {
  const base = templateId.replace(/[^a-zA-Z0-9]+/g, '_');
  const existing = new Set<string>();
  for (const page of project.pages) {
    for (const id of Object.keys(page.components)) existing.add(id);
  }
  let counter = existing.size + 1;
  while (existing.has(`${base}_${counter}`)) {
    counter += 1;
  }
  return `${base}_${counter}`;
}

function generatePageId(project: Project): string {
  const existing = new Set(project.pages.map((p) => p.id));
  let idx = project.pages.length + 1;
  while (existing.has(`page_${idx}`)) idx += 1;
  return `page_${idx}`;
}

function removeComponentSubtree(page: Page, componentId: string): void {
  const comp = page.components[componentId];
  if (!comp) return;

  for (const childId of [...comp.childIds]) {
    removeComponentSubtree(page, childId);
  }

  if (comp.parentId && page.components[comp.parentId]) {
    page.components[comp.parentId].childIds = page.components[comp.parentId].childIds.filter(
      (id) => id !== componentId,
    );
  } else {
    page.rootComponentIds = page.rootComponentIds.filter((id) => id !== componentId);
  }

  delete page.components[componentId];
}

export function applyCommands<RenderResult>(
  initialProject: Project,
  rawCommands: unknown[],
  registry: TemplateRegistry<RenderResult>,
): ExecutionResult {
  const snapshot = deepClone(initialProject);
  let draft = deepClone(initialProject);
  const appliedCommands: Command[] = [];
  const summary: string[] = [];
  const errors: InterpreterIssue[] = [];

  for (let i = 0; i < rawCommands.length; i += 1) {
    const raw = rawCommands[i];
    try {
      assertSafeObject(raw, `commands[${i}]`);
      const cmd = CommandSchema.parse(raw);

      switch (cmd.operation) {
        case 'SET_PRESENTATION':
          draft.presentation = cmd.presentation;
          summary.push('Selected ' + cmd.presentation + ' presentation.');
          break;
        case 'SET_DEMO_PACK': {
          const collection = draft.collections.find(item => item.id === 'products');
          const pack = DEMO_PACKS[cmd.packId];
          if (!collection) {
            draft.demoPack = pack.id;
            summary.push('Selected the ' + pack.name + ' demo media.');
            break;
          }
          const engine = new DataEngine({ collections: [{ ...collection, seedData: [] }], namespace: 'demo' });
          collection.seedData = (cmd.products ?? pack.products).map(product => {
            const validation = engine.validateRecord(collection.id, product);
            if (!validation.valid) throw new Error(product.id + ': ' + validation.errors.join(', '));
            return validation.normalized;
          });
          draft.demoPack = pack.id;
          summary.push('Loaded the ' + pack.name + ' demo catalog and media.');
          break;
        }
        case 'START_PROJECT': {
          if (i !== 0) throw new Error('START must be the first command.');
          const build = registry.get(cmd.templateId)?.buildProject;
          if (!build) throw new Error('Unknown project starter "' + cmd.templateId + '".');
          draft = {
            ...build(cmd.name ? sanitizeText(cmd.name).trim() : undefined),
            id: draft.id,
            createdAt: draft.createdAt,
          };
          summary.push('Started "' + draft.name + '" from ' + cmd.templateId);
          break;
        }
        case 'CREATE_APP': {
          const cleanName = sanitizeText(cmd.name).trim();
          const newProj = createEmptyProject({
            id: draft.id,
            name: cleanName,
            description: cmd.description !== undefined ? sanitizeText(cmd.description) : draft.description,
          });
          if (cmd.currency) newProj.theme.currency = cmd.currency;
          draft = newProj;
          summary.push(`Created application "${cleanName}"`);
          break;
        }
        case 'ADD_PAGE': {
          const cleanName = sanitizeText(cmd.name).trim();
          const existing = findPage(draft, cleanName);
          if (existing) {
            if (cmd.icon) {
              existing.icon = cmd.icon;
            }
            summary.push(`Page "${cleanName}" already exists (kept existing page)`);
            break;
          }
          const pageId = cmd.pageId && isSafeIdentifier(cmd.pageId) ? cmd.pageId : generatePageId(draft);
          draft.pages.push({
            id: pageId,
            name: cleanName,
            slug: slugify(cleanName),
            icon: cmd.icon || 'FileText',
            rootComponentIds: [],
            components: {},
          });
          summary.push(`Added page "${cleanName}"`);
          break;
        }
        case 'REMOVE_PAGE': {
          if (draft.pages.length <= 1) {
            throw new Error('Cannot remove the last remaining page of a project.');
          }
          const target = findPage(draft, cmd.page);
          if (!target) {
            throw new Error(`Page "${cmd.page}" was not found.`);
          }
          draft.pages = draft.pages.filter((p) => p.id !== target.id);
          summary.push(`Removed page "${target.name}"`);
          break;
        }
        case 'RENAME_PAGE': {
          const target = findPage(draft, cmd.page);
          if (!target) throw new Error(`Page "${cmd.page}" was not found.`);
          const cleanName = sanitizeText(cmd.newName).trim();
          const oldName = target.name;
          target.name = cleanName;
          target.slug = slugify(cleanName);
          summary.push(`Renamed page "${oldName}" to "${cleanName}"`);
          break;
        }
        case 'ADD_TEMPLATE': {
          const canonicalId = registry.resolveId(cmd.templateId);
          if (!canonicalId) {
            throw new Error(`Unknown template "${cmd.templateId}".`);
          }
          const def = registry.get(canonicalId)!;
          let page = findPage(draft, cmd.page);
          if (!page && cmd.page === 'Storefront' && draft.pages.length > 0) {
            page = draft.pages[0];
          }
          if (!page) {
            throw new Error(`Target page "${cmd.page}" does not exist.`);
          }

          const existingPageTemplates = Object.values(page.components).map((c) => c.templateId);
          const compat = registry.checkCompatibility(existingPageTemplates, canonicalId);
          if (!compat.compatible) {
            throw new Error([...compat.conflicts, ...compat.missingRequires].join('; '));
          }

          const defaults = registry.getDefaultProps(canonicalId);
          const mergedProps = { ...defaults, ...(cmd.props || {}) };
          const propValidation = registry.validateProps(canonicalId, mergedProps);
          if (!propValidation.valid) {
            throw new Error(propValidation.errors.join('; '));
          }

          const compId = cmd.componentId
            ? cmd.componentId
            : generateStableComponentId(draft, canonicalId);
          if (!isSafeIdentifier(compId)) {
            throw new Error(`Invalid componentId "${compId}"`);
          }
          if (page.components[compId] || findComponentLocation(draft, compId)) {
            throw new Error(`Component ID "${compId}" already exists.`);
          }

          let parentId: string | null = cmd.parentId ?? null;
          if (parentId) {
            const parentComp = page.components[parentId];
            if (!parentComp) {
              throw new Error(`Parent component "${parentId}" not found on page "${page.name}".`);
            }
            const parentDef = registry.get(parentComp.templateId);
            if (!parentDef?.manifest.isContainer) {
              throw new Error(`Component "${parentId}" (${parentComp.templateId}) cannot contain children.`);
            }
          }

          const instance: ComponentInstance = {
            id: compId,
            templateId: canonicalId,
            templateVersion: def.manifest.version,
            parentId,
            childIds: [],
            props: mergedProps,
            style: {},
            dataBinding: def.manifest.defaultBinding ? deepClone(def.manifest.defaultBinding) : undefined,
            events: [],
          };

          page.components[compId] = instance;
          const targetList = parentId ? page.components[parentId].childIds : page.rootComponentIds;
          if (cmd.index !== undefined && cmd.index >= 0 && cmd.index <= targetList.length) {
            targetList.splice(cmd.index, 0, compId);
          } else {
            targetList.push(compId);
          }
          draft.templateVersions[canonicalId] = def.manifest.version;
          summary.push(`Added ${def.manifest.name} (${canonicalId}) to "${page.name}" as ${compId}`);
          break;
        }
        case 'REMOVE_TEMPLATE': {
          const loc = findComponentLocation(draft, cmd.componentId, registry);
          if (!loc) {
            throw new Error(`Component "${cmd.componentId}" not found.`);
          }
          removeComponentSubtree(loc.page, loc.component.id);
          summary.push(`Removed component "${loc.component.id}" from "${loc.page.name}"`);
          break;
        }
        case 'MOVE_TEMPLATE': {
          const loc = findComponentLocation(draft, cmd.componentId, registry);
          if (!loc) {
            throw new Error(`Component "${cmd.componentId}" not found.`);
          }
          const destPage = cmd.targetPage ? findPage(draft, cmd.targetPage) : loc.page;
          if (!destPage) {
            throw new Error(`Target page "${cmd.targetPage}" not found.`);
          }

          const comp = loc.component;
          // Detach from old parent/root
          if (comp.parentId && loc.page.components[comp.parentId]) {
            loc.page.components[comp.parentId].childIds = loc.page.components[
              comp.parentId
            ].childIds.filter((id) => id !== comp.id);
          } else {
            loc.page.rootComponentIds = loc.page.rootComponentIds.filter((id) => id !== comp.id);
          }

          // Move subtree across pages if needed
          if (destPage.id !== loc.page.id) {
            const moveSubtree = (id: string) => {
              const node = loc.page.components[id];
              if (!node) return;
              destPage.components[id] = node;
              delete loc.page.components[id];
              for (const childId of node.childIds) moveSubtree(childId);
            };
            moveSubtree(comp.id);
          }

          const newParentId =
            cmd.targetParentId === undefined ? comp.parentId : cmd.targetParentId;
          if (newParentId) {
            const p = destPage.components[newParentId];
            if (!p) throw new Error(`Target parent "${newParentId}" not found on "${destPage.name}".`);
            if (newParentId === comp.id) throw new Error('Cannot move component into itself.');
            comp.parentId = newParentId;
            const list = p.childIds;
            const idx =
              cmd.index !== undefined ? Math.max(0, Math.min(cmd.index, list.length)) : list.length;
            list.splice(idx, 0, comp.id);
          } else {
            comp.parentId = null;
            const list = destPage.rootComponentIds;
            const idx =
              cmd.index !== undefined ? Math.max(0, Math.min(cmd.index, list.length)) : list.length;
            list.splice(idx, 0, comp.id);
          }

          summary.push(`Moved component "${comp.id}" on "${destPage.name}"`);
          break;
        }
        case 'UPDATE_PROPERTY': {
          const loc = findComponentLocation(draft, cmd.componentId, registry);
          if (!loc) {
            throw new Error(`Component "${cmd.componentId}" not found.`);
          }
          const comp = loc.component;

          if (cmd.property.startsWith('style.')) {
            const styleKey = cmd.property.slice('style.'.length);
            const candidateStyle = { ...comp.style, [styleKey]: cmd.value };
            comp.style = ComponentStyleSchema.parse(candidateStyle);
            summary.push(`Updated ${comp.id}.${cmd.property}`);
            break;
          }
          if (cmd.property === 'style' && cmd.value && typeof cmd.value === 'object') {
            comp.style = ComponentStyleSchema.parse({ ...comp.style, ...(cmd.value as object) });
            summary.push(`Updated ${comp.id}.style`);
            break;
          }
          if (cmd.property === 'visibility') {
            comp.visibility =
              cmd.value === null || cmd.value === undefined
                ? undefined
                : SimpleConditionSchema.parse(cmd.value);
            summary.push(`Updated ${comp.id}.visibility`);
            break;
          }
          if (cmd.property === 'validation') {
            comp.validation =
              cmd.value === null || cmd.value === undefined
                ? undefined
                : z.array(ValidationRuleSchema).parse(cmd.value);
            summary.push(`Updated ${comp.id}.validation`);
            break;
          }

          const check = registry.validateProperty(comp.templateId, cmd.property, cmd.value);
          if (!check.valid) {
            throw new Error(check.error || `Invalid property "${cmd.property}".`);
          }
          comp.props[cmd.property] =
            typeof check.coerced === 'string' ? sanitizeText(check.coerced) : check.coerced;
          summary.push(`Updated ${comp.id}.${cmd.property}`);
          break;
        }
        case 'CONNECT_DATA': {
          const loc = findComponentLocation(draft, cmd.componentId, registry);
          if (!loc) {
            throw new Error(`Component "${cmd.componentId}" not found.`);
          }
          if (
            cmd.dataBinding.collectionId &&
            !draft.collections.some((c) => c.id === cmd.dataBinding.collectionId) &&
            !findComponentLocation(draft, cmd.dataBinding.collectionId, registry)
          ) {
            throw new Error(
              `Collection "${cmd.dataBinding.collectionId}" does not exist in project.`,
            );
          }
          loc.component.dataBinding = deepClone(cmd.dataBinding);
          summary.push(
            `Bound ${loc.component.id} to "${cmd.dataBinding.collectionId || 'none'}"`,
          );
          break;
        }
        case 'CONNECT_ACTION': {
          const loc = findComponentLocation(draft, cmd.componentId, registry);
          if (!loc) {
            throw new Error(`Component "${cmd.componentId}" not found.`);
          }
          const comp = loc.component;
          const existingIdx = comp.events.findIndex((e) => e.event === cmd.event);
          if (existingIdx >= 0) {
            if (cmd.replace) {
              comp.events[existingIdx].actions = deepClone(cmd.actions);
            } else {
              comp.events[existingIdx].actions.push(...deepClone(cmd.actions));
            }
          } else {
            comp.events.push({
              id: `ev_${cmd.event}_${comp.events.length + 1}`,
              event: cmd.event,
              actions: deepClone(cmd.actions),
            });
          }
          summary.push(
            `Connected ${cmd.actions.length} action(s) to ${comp.id}.${cmd.event}`,
          );
          break;
        }
        case 'SET_THEME': {
          if (cmd.mode && cmd.mode !== draft.theme.mode) {
            const base = cmd.mode === 'dark' ? getDarkThemeDefaults() : getLightThemeDefaults();
            draft.theme = {
              ...base,
              currency: draft.theme.currency,
              locale: draft.theme.locale,
            };
          }
          if (cmd.primaryColor) draft.theme.primaryColor = cmd.primaryColor;
          if (cmd.accentColor) draft.theme.accentColor = cmd.accentColor;
          if (cmd.backgroundColor) draft.theme.backgroundColor = cmd.backgroundColor;
          if (cmd.surfaceColor) draft.theme.surfaceColor = cmd.surfaceColor;
          if (cmd.textColor) draft.theme.textColor = cmd.textColor;
          if (cmd.currency) draft.theme.currency = cmd.currency;
          if (cmd.locale) draft.theme.locale = cmd.locale;
          if (cmd.borderRadius !== undefined) draft.theme.borderRadius = cmd.borderRadius;
          summary.push(`Updated theme (${draft.theme.mode}, ${draft.theme.primaryColor}, ${draft.theme.currency})`);
          break;
        }
        case 'ENABLE_FEATURE': {
          if (!draft.features.includes(cmd.feature)) {
            draft.features.push(cmd.feature);
          }
          summary.push(`Enabled feature "${cmd.feature}"`);
          break;
        }
        case 'DISABLE_FEATURE': {
          draft.features = draft.features.filter((f) => f !== cmd.feature);
          summary.push(`Disabled feature "${cmd.feature}"`);
          break;
        }
        case 'ADD_COLLECTION': {
          const existing = draft.collections.find((c) => c.id === cmd.id);
          if (existing) {
            existing.name = cmd.name;
            existing.fields = deepClone(cmd.fields);
            if (cmd.seedData) existing.seedData = deepClone(cmd.seedData);
            summary.push(`Updated collection "${cmd.id}"`);
          } else {
            draft.collections.push({
              id: cmd.id,
              name: cmd.name,
              fields: deepClone(cmd.fields),
              seedData: cmd.seedData ? deepClone(cmd.seedData) : [],
            });
            summary.push(`Added collection "${cmd.id}"`);
          }
          break;
        }
        case 'SET_FIELD_OPTIONS': {
          const collection = draft.collections.find(item => item.id === cmd.collectionId);
          const field = collection?.fields.find(item => item.name === cmd.field);
          if (field?.type !== 'select') {
            throw new Error('Unknown select field "' + cmd.collectionId + '.' + cmd.field + '".');
          }
          field.options = [...new Set(cmd.options)];
          summary.push('Updated options for "' + cmd.collectionId + '.' + cmd.field + '".');
          break;
        }
        case 'SET_SEED': {
          const collection = draft.collections.find(item => item.id === cmd.collectionId);
          if (!collection) throw new Error('Unknown collection "' + cmd.collectionId + '".');
          const engine = new DataEngine({ collections: [{ ...collection, seedData: [] }], namespace: 'dsl' });
          const ids = new Set<string>();
          collection.seedData = cmd.records.map(record => {
            if (ids.has(record.id)) throw new Error('Duplicate seed record ID "' + record.id + '".');
            ids.add(record.id);
            const validation = engine.validateRecord(collection.id, record);
            if (!validation.valid) throw new Error(record.id + ': ' + validation.errors.join(', '));
            return validation.normalized;
          });
          summary.push('Seeded ' + cmd.records.length + ' records in "' + collection.id + '".');
          break;
        }
        case 'ADD_FIELD': {
          const col = draft.collections.find((c) => c.id === cmd.collectionId);
          if (!col) throw new Error(`Collection "${cmd.collectionId}" not found.`);
          const idx = col.fields.findIndex((f) => f.name === cmd.field.name);
          if (idx >= 0) {
            col.fields[idx] = deepClone(cmd.field);
          } else {
            col.fields.push(deepClone(cmd.field));
          }
          summary.push(`Added field "${cmd.field.name}" to collection "${col.id}"`);
          break;
        }
        case 'REMOVE_COLLECTION': {
          const exists = draft.collections.some((c) => c.id === cmd.collectionId);
          if (!exists) throw new Error(`Collection "${cmd.collectionId}" not found.`);
          draft.collections = draft.collections.filter((c) => c.id !== cmd.collectionId);
          summary.push(`Removed collection "${cmd.collectionId}"`);
          break;
        }
      }

      appliedCommands.push(cmd);
    } catch (err) {
      const formattedMessage =
        err instanceof z.ZodError
          ? err.issues
              .map((iss) => `${iss.path.length > 0 ? iss.path.join('.') : 'command'}: ${iss.message}`)
              .join('; ')
          : err instanceof Error
            ? err.message
            : String(err);
      errors.push({
        index: i,
        operation:
          raw && typeof raw === 'object' && 'operation' in raw
            ? String((raw as { operation?: unknown }).operation)
            : 'UNKNOWN',
        message: formattedMessage,
      });
      return {
        ok: false,
        project: snapshot,
        appliedCommands: [],
        summary: [],
        errors,
        rolledBack: true,
      };
    }
  }

  draft.updatedAt = new Date().toISOString();
  const validated = ProjectSchema.safeParse(draft);
  if (!validated.success) {
    return {
      ok: false,
      project: snapshot,
      appliedCommands: [],
      summary: [],
      errors: [
        {
          index: rawCommands.length - 1,
          operation: 'SCHEMA_VALIDATION',
          message: validated.error.issues.map((iss) => iss.message).join('; '),
        },
      ],
      rolledBack: true,
    };
  }

  return {
    ok: true,
    project: validated.data,
    appliedCommands,
    summary,
    errors: [],
    rolledBack: false,
  };
}

export interface CommandPreview {
  valid: boolean;
  appliedCommands: Command[];
  summary: string[];
  readableCommands: string[];
  errors: InterpreterIssue[];
  resultingProject: Project;
}

export function previewCommandChanges<RenderResult>(
  project: Project,
  rawCommands: unknown[],
  registry: TemplateRegistry<RenderResult>,
): CommandPreview {
  const result = applyCommands(project, rawCommands, registry);
  return {
    valid: result.ok,
    appliedCommands: result.appliedCommands,
    summary: result.summary,
    readableCommands: result.appliedCommands.map(commandToText),
    errors: result.errors,
    resultingProject: result.project,
  };
}
