import { z } from 'zod';
import type { Project } from '../schema/project.js';
import type { TemplateRegistry } from '../registry/registry.js';
import { retrieveRelevantTemplates } from './retriever.js';
import { SUPPORTED_OPERATIONS } from '../commands/schema.js';
import { parseCommandScript } from '../commands/parser.js';
import { previewCommandChanges } from '../commands/interpreter.js';

export const MAX_AI_PROMPT_LENGTH = 32_000;

export const AiResponseSchema = z.object({
  summary: z.string().default(''),
  unsupported: z.array(z.string()).default([]),
  script: z.string().max(32_000).optional(),
  commands: z.array(z.record(z.unknown())).default([]),
});
export type AiStructuredResponse = z.infer<typeof AiResponseSchema>;

export const COMMAND_SCHEMAS: Record<string, Record<string, unknown>> = {
  SET_PRESENTATION: { operation: 'SET_PRESENTATION', presentation: 'cinematic|editorial|minimal' },
  SET_DEMO_PACK: { operation: 'SET_DEMO_PACK', packId: 'outdoor|books|workspace' },
  START_PROJECT: { operation: 'START_PROJECT', templateId: 'project.ecommerce_store', name: '<optional app name>' },
  CREATE_APP: { operation: 'CREATE_APP', name: '<string>', description: '<optional string>', currency: '<optional USD|VND|EUR>' },
  ADD_PAGE: { operation: 'ADD_PAGE', name: '<string>', icon: '<optional Lucide icon>' },
  REMOVE_PAGE: { operation: 'REMOVE_PAGE', page: '<existing page id or name>' },
  RENAME_PAGE: { operation: 'RENAME_PAGE', page: '<existing page id or name>', newName: '<string>' },
  ADD_TEMPLATE: {
    operation: 'ADD_TEMPLATE',
    templateId: '<exact id from relevantTemplates>',
    page: '<required: existing page id or name, or page added earlier in commands>',
    parentId: '<optional: existing container componentId>',
    componentId: '<optional stable id>',
    index: '<optional 0-based number>',
    props: '<optional object using only properties from relevantTemplates>',
  },
  REMOVE_TEMPLATE: { operation: 'REMOVE_TEMPLATE', componentId: '<existing componentId>' },
  MOVE_TEMPLATE: { operation: 'MOVE_TEMPLATE', componentId: '<existing componentId>', targetPage: '<optional page>', targetParentId: '<optional parentId|null>', index: '<optional number>' },
  UPDATE_PROPERTY: { operation: 'UPDATE_PROPERTY', componentId: '<existing componentId>', property: '<property name or style.*>', value: '<value>' },
  CONNECT_DATA: { operation: 'CONNECT_DATA', componentId: '<existing componentId>', dataBinding: { collectionId: '<collectionId>', field: '<optional field>', aggregation: '<optional sum|avg|count|min|max>', groupByField: '<optional field>' } },
  CONNECT_ACTION: { operation: 'CONNECT_ACTION', componentId: '<existing componentId>', event: '<onClick|onSubmit|onChange|onRowClick|onDelete|onToggle|onLoad>', actions: [{ id: 'act_1', type: '<action.*>', params: {} }] },
  SET_THEME: { operation: 'SET_THEME', mode: '<optional light|dark>', primaryColor: '<optional hex>', currency: '<optional USD|VND|EUR>' },
  ENABLE_FEATURE: { operation: 'ENABLE_FEATURE', feature: '<string>' },
  DISABLE_FEATURE: { operation: 'DISABLE_FEATURE', feature: '<string>' },
  ADD_COLLECTION: { operation: 'ADD_COLLECTION', id: '<identifier>', name: '<string>', fields: [{ name: '<name>', label: '<label>', type: '<string|number|boolean|date|select|relation>', required: '<optional bool>' }] },
  ADD_FIELD: { operation: 'ADD_FIELD', collectionId: '<collectionId>', field: { name: '<name>', label: '<label>', type: '<string|number|boolean|date|select|relation>' } },
  SET_FIELD_OPTIONS: { operation: 'SET_FIELD_OPTIONS', collectionId: '<collection id>', field: '<select field>', options: ['<value>'] },
  SET_SEED: { operation: 'SET_SEED', collectionId: '<collection id>', records: [{ id: '<unique id>' }] },
  REMOVE_COLLECTION: { operation: 'REMOVE_COLLECTION', collectionId: '<collectionId>' },
};

export const AI_SYSTEM_INSTRUCTION = `You develop applications by writing TemplateForge DSL.
Return a JSON object with "summary" (string), "unsupported" (array of strings), and "script" (a Markdown document as a JSON string).
Place executable lines inside a fenced dsl code block. Start each command on its own line. JSON arrays and objects may span multiple lines. Never generate arbitrary source code or terminal commands.
Use only registered templates and their supported properties. Never invent template IDs. Describe unsupported requests in "unsupported". Use an empty script for no changes.

DSL syntax (arguments with spaces use double quotes, values may be JSON):
START project.ecommerce_store "Shop Name"                # only for an explicitly requested new store, first line
CREATE_APP "App Name"                                    # starts an empty app, only for explicitly requested new apps
ADD_PAGE "About"
USE ui.badge TO "About" AS about_badge WITH {"text":"New"}
SET about_badge.text "Welcome"
SET primary_color "#2563EB"
SET currency USD
USE theme.modern
RENAME_PAGE "About" TO "Our Story"
REMOVE_PAGE "Our Story"
REMOVE_TEMPLATE about_badge
MOVE_TEMPLATE about_badge TO "About" INDEX 0
CONNECT_DATA about_badge TO products FIELD name
CONNECT_ACTION component_id ON onClick DO action.navigate WITH {"page":"Storefront"}
ENABLE ecommerce
DISABLE ecommerce
COLLECTION customers "Customers"
FIELD email string REQUIRED
SEED customers [{"id":"customer_1","email":"sample@example.com"}]
OPTIONS products.category ["Fiction","Nonfiction"]
REMOVE_COLLECTION customers

Inline comments above explain syntax. In the script, comments must go on separate lines starting with #.
SEED replaces a collection's initial data. Use the existing collection fields and a unique id on each record.
When a store changes product categories, use OPTIONS products.category with the new values before SEED products if category is a select field. The standard catalog filters on products.category, so it does not need a separate categories collection.
A request to transform the current site is an edit. Keep its existing pages and components and do not use START or CREATE_APP.
Always specify the page on USE when adding a component. Use PARENT <componentId> for nesting.
Preserve unrelated content. When starting project.ecommerce_store, the base already contains the product catalog, detail page, cart, checkout, orders, account and merchant admin. Use SET ec_hero.headline, SET ec_hero.subtitle and SET ec_catalog.title to customize it. Use SET ec_checkout.codOnly true for cash-on-delivery-only checkout. Its pages are Storefront, Product Details, Cart & Checkout, Orders, Admin Panel and Account.`;

export function buildCompactProjectContext(project: Project): object {
  return {
    name: project.name,
    presentation: project.presentation,
    demoPack: project.demoPack,
    theme: {
      mode: project.theme.mode,
      primaryColor: project.theme.primaryColor,
      currency: project.theme.currency,
    },
    features: project.features,
    collections: project.collections.map((c) => ({
      id: c.id,
      name: c.name,
      fields: c.fields.map((f) => ({ name: f.name, type: f.type, required: f.required, options: f.options })),
    })),
    pages: project.pages.map((p) => ({
      id: p.id,
      name: p.name,
      components: Object.values(p.components).map((c) => ({
        id: c.id,
        templateId: c.templateId,
        parentId: c.parentId,
        dataBinding: c.dataBinding,
        visibility: c.visibility,
        events: c.events.map(event => ({ event: event.event, actions: event.actions.map(action => action.type) })),
        props: c.props,
      })),
    })),
  };
}

export function buildAiUserPrompt<RenderResult>(
  instruction: string,
  project: Project,
  registry: TemplateRegistry<RenderResult>,
  audit?: { scenario: 'web' | 'cod'; expectedText?: string; verificationEvidence: string },
): string {
  const query = audit?.scenario === 'cod'
    ? instruction + ' storefront product catalog shopping cart COD checkout merchant order management'
    : instruction;
  const relevantTemplates = retrieveRelevantTemplates(query, registry, 18);
  return JSON.stringify(
    {
      instruction,
      audit,
      supportedOperations: SUPPORTED_OPERATIONS,
      commandSchemas: COMMAND_SCHEMAS,
      relevantTemplates,
      currentProject: buildCompactProjectContext(project),
      outputRules: [
        'For USE, select template IDs listed in relevantTemplates.',
        'Use ONLY property names listed for that templateId in relevantTemplates (or style.color, style.background, style.fontSize, style.width, style.height, style.margin, style.padding, style.border).',
        'Every ADD_TEMPLATE command MUST specify "page" matching an existing page id/name or a page created by an earlier ADD_PAGE command.',
        'Use component IDs from the active project or chosen starter when updating, removing, moving, or connecting components.',
      ],
    },
    (key, value) => {
      if (audit && /password|token|secret|apiKey|privateKey/i.test(key)) return undefined;
      if (audit && typeof value === 'string' && value.startsWith('data:')) return '[embedded asset]';
      return value;
    },
    2,
  );
}

function findPageIdByComponent(project: Project, componentId: string): string | undefined {
  for (const page of project.pages) {
    if (page.components[componentId]) return page.id;
  }
  return undefined;
}

export function normalizeAiCommand(
  raw: Record<string, unknown>,
  project: Project,
  createdComponentPages?: Map<string, string>,
): Record<string, unknown> {
  const op = typeof raw.operation === 'string' ? raw.operation.toUpperCase() : raw.operation;
  const cmd: Record<string, unknown> = { ...raw, operation: op };

  switch (op) {
    case 'ADD_TEMPLATE': {
      if (!cmd.templateId) {
        cmd.templateId = cmd.template ?? cmd.type;
      }
      if (!cmd.parentId && cmd.parent !== undefined) {
        cmd.parentId = cmd.parent;
      }
      if (!cmd.page) {
        cmd.page = cmd.pageId ?? cmd.pageName ?? cmd.targetPage ?? cmd.to;
      }
      if (!cmd.page && typeof cmd.parentId === 'string' && cmd.parentId) {
        const inferred =
          createdComponentPages?.get(cmd.parentId) ??
          findPageIdByComponent(project, cmd.parentId);
        if (inferred) cmd.page = inferred;
      }
      if (!cmd.componentId && typeof cmd.id === 'string') {
        cmd.componentId = cmd.id;
      }
      if (!cmd.props && (cmd.properties || cmd.config)) {
        cmd.props = cmd.properties ?? cmd.config;
      }
      if (
        createdComponentPages &&
        typeof cmd.componentId === 'string' &&
        typeof cmd.page === 'string'
      ) {
        createdComponentPages.set(cmd.componentId, cmd.page);
      }
      delete cmd.template;
      delete cmd.type;
      delete cmd.parent;
      delete cmd.pageId;
      delete cmd.pageName;
      delete cmd.targetPage;
      delete cmd.to;
      delete cmd.id;
      delete cmd.properties;
      delete cmd.config;
      break;
    }
    case 'REMOVE_PAGE': {
      if (!cmd.page) cmd.page = cmd.pageId ?? cmd.pageName ?? cmd.name;
      delete cmd.pageId;
      delete cmd.pageName;
      break;
    }
    case 'RENAME_PAGE': {
      if (!cmd.page) cmd.page = cmd.pageId ?? cmd.pageName ?? cmd.oldName;
      if (!cmd.newName && cmd.name) cmd.newName = cmd.name;
      delete cmd.pageId;
      delete cmd.pageName;
      delete cmd.oldName;
      break;
    }
    case 'REMOVE_TEMPLATE':
    case 'UPDATE_PROPERTY': {
      if (!cmd.componentId) cmd.componentId = cmd.id ?? cmd.targetComponentId;
      delete cmd.id;
      delete cmd.targetComponentId;
      break;
    }
    case 'MOVE_TEMPLATE': {
      if (!cmd.componentId) cmd.componentId = cmd.id;
      if (!cmd.targetPage && (cmd.page || cmd.pageId)) {
        cmd.targetPage = cmd.page ?? cmd.pageId;
      }
      delete cmd.id;
      delete cmd.page;
      delete cmd.pageId;
      break;
    }
    case 'CONNECT_DATA': {
      if (!cmd.componentId) cmd.componentId = cmd.id;
      if (!cmd.dataBinding && (cmd.collectionId || cmd.collection)) {
        cmd.dataBinding = {
          collectionId: cmd.collectionId ?? cmd.collection,
          ...(cmd.field ? { field: cmd.field } : {}),
          ...(cmd.aggregation ? { aggregation: cmd.aggregation } : {}),
          ...(cmd.groupByField ? { groupByField: cmd.groupByField } : {}),
        };
      }
      delete cmd.id;
      delete cmd.collectionId;
      delete cmd.collection;
      delete cmd.field;
      delete cmd.aggregation;
      delete cmd.groupByField;
      break;
    }
    case 'CONNECT_ACTION': {
      if (!cmd.componentId) cmd.componentId = cmd.id;
      if (!cmd.actions && cmd.action && typeof cmd.action === 'object') {
        cmd.actions = [cmd.action];
      } else if (!cmd.actions && typeof cmd.actionType === 'string') {
        cmd.actions = [{ id: 'act_1', type: cmd.actionType, params: (cmd.params as Record<string, unknown>) || {} }];
      }
      if (Array.isArray(cmd.actions)) {
        cmd.actions = cmd.actions.map((step, idx) =>
          step && typeof step === 'object'
            ? { id: `act_${idx + 1}`, ...(step as Record<string, unknown>) }
            : step,
        );
      }
      delete cmd.id;
      delete cmd.action;
      delete cmd.actionType;
      delete cmd.params;
      break;
    }
    case 'SET_THEME': {
      if (!cmd.mode && cmd.theme) cmd.mode = cmd.theme;
      delete cmd.theme;
      break;
    }
    case 'ENABLE_FEATURE':
    case 'DISABLE_FEATURE': {
      if (!cmd.feature && cmd.name) cmd.feature = cmd.name;
      delete cmd.name;
      break;
    }
    case 'ADD_COLLECTION': {
      if (!cmd.id && cmd.collectionId) cmd.id = cmd.collectionId;
      if (!cmd.name && cmd.id) cmd.name = cmd.id;
      delete cmd.collectionId;
      break;
    }
    case 'REMOVE_COLLECTION': {
      if (!cmd.collectionId && cmd.id) cmd.collectionId = cmd.id;
      delete cmd.id;
      break;
    }
  }

  return cmd;
}

export interface ValidatedAiPlan {
  ok: boolean;
  summary: string;
  unsupported: string[];
  script?: string;
  readableCommands: string[];
  commands: unknown[];
  changeSummary: string[];
  errors: string[];
  resultingProject: Project;
}

export function validateAiResponse<RenderResult>(
  rawContent: string,
  project: Project,
  registry: TemplateRegistry<RenderResult>,
  options?: { ignorePresentation?: boolean },
): ValidatedAiPlan {
  let jsonText = rawContent.trim();
  const fenced = jsonText.match(/^```(?:json)?\s*([\s\S]*?)```$/i);
  if (fenced) {
    jsonText = fenced[1].trim();
  }

  let parsedRaw: unknown;
  try {
    parsedRaw = JSON.parse(jsonText);
  } catch (err) {
    return {
      ok: false,
      summary: 'AI returned invalid JSON.',
      unsupported: [],
      readableCommands: [],
      commands: [],
      changeSummary: [],
      errors: [err instanceof Error ? err.message : 'Invalid JSON from AI provider.'],
      resultingProject: project,
    };
  }

  const envelope = AiResponseSchema.safeParse(parsedRaw);
  if (!envelope.success) {
    return {
      ok: false,
      summary: 'AI response failed schema envelope check.',
      unsupported: [],
      readableCommands: [],
      commands: [],
      changeSummary: [],
      errors: envelope.error.issues.map((i) => i.message),
      resultingProject: project,
    };
  }

  const { summary, unsupported } = envelope.data;
  const script = options?.ignorePresentation
    ? envelope.data.script?.replace(/^[ \t]*(?:LOOK|SET_PRESENTATION)\b[^\r\n]*/gim, '')
    : envelope.data.script;
  const legacyCommands = options?.ignorePresentation
    ? envelope.data.commands.filter(command => String(command.operation).toUpperCase() !== 'SET_PRESENTATION')
    : envelope.data.commands;
  const parsed = script?.trim() ? parseCommandScript(script) : undefined;
  if (parsed && !parsed.valid) {
    return {
      ok: false, summary, unsupported, script, readableCommands: [], commands: [], changeSummary: [],
      errors: parsed.errors.map(error => 'Line ' + error.line + ': ' + error.message),
      resultingProject: project,
    };
  }
  const commands = script === undefined ? legacyCommands : parsed?.commands ?? [];
  if (commands.length === 0) {
    return {
      ok: true,
      summary,
      unsupported,
      readableCommands: [],
      commands: [],
      changeSummary: unsupported.length > 0 ? ['No project changes applied (unsupported request).'] : [],
      errors: [],
      resultingProject: project,
    };
  }

  const createdComponentPages = new Map<string, string>();
  const normalizedCommands = parsed?.commands ?? legacyCommands.map((c) =>
    normalizeAiCommand(c, project, createdComponentPages),
  );
  const preview = previewCommandChanges(project, normalizedCommands, registry);
  if (!preview.valid) {
    return {
      ok: false,
      summary,
      unsupported,
      readableCommands: [],
      commands: [],
      changeSummary: [],
      errors: preview.errors.map((e) => `[${e.operation}] ${e.message}`),
      resultingProject: project,
    };
  }

  return {
    ok: true,
    summary,
    unsupported,
    script,
    readableCommands: preview.readableCommands,
    commands: preview.appliedCommands,
    changeSummary: preview.summary,
    errors: [],
    resultingProject: preview.resultingProject,
  };
}
