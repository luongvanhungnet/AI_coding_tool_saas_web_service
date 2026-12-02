import { ZodError } from 'zod';
import { Command, CommandSchema } from './schema.js';
import { FieldType } from '../schema/project.js';

export interface ParseError {
  line: number;
  raw: string;
  message: string;
}

export interface ParseResult {
  valid: boolean;
  commands: Command[];
  errors: ParseError[];
}

interface Token {
  value: string;
  quoted: boolean;
}

function tokenizeCommand(line: string, readContinuation: () => string | undefined): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let len = line.length;

  while (i < len) {
    while (i < len && /\s/.test(line[i])) i += 1;
    if (i >= len) break;

    const ch = line[i];
    if (ch === '"' || ch === "'") {
      const quote = ch;
      i += 1;
      let buf = '';
      let closed = false;
      while (i < len) {
        if (line[i] === '\\' && i + 1 < len) {
          const next = line[i + 1];
          if (next === 'n') buf += '\n';
          else if (next === 'r') buf += '\r';
          else if (next === 't') buf += '\t';
          else buf += next;
          i += 2;
        } else if (line[i] === quote) {
          closed = true;
          i += 1;
          break;
        } else {
          buf += line[i];
          i += 1;
        }
      }
      if (!closed) {
        throw new Error('Unterminated string literal.');
      }
      tokens.push({ value: buf, quoted: true });
    } else if (ch === '{' || ch === '[') {
      const open = ch;
      const close = ch === '{' ? '}' : ']';
      let depth = 0;
      let inStr: string | null = null;
      const start = i;
      while (true) {
        if (i >= len) {
          if (inStr) break;
          const continuation = readContinuation();
          if (continuation === undefined) break;
          line += '\n' + continuation;
          len = line.length;
        }
        const c = line[i];
        if (inStr) {
          if (c === '\\') {
            i += 2;
            continue;
          }
          if (c === inStr) inStr = null;
        } else {
          if (c === '"' || c === "'") inStr = c;
          else if (c === open) depth += 1;
          else if (c === close) {
            depth -= 1;
            if (depth === 0) {
              i += 1;
              break;
            }
          }
        }
        i += 1;
      }
      if (depth !== 0) {
        throw new Error(`Unterminated ${open}...${close} JSON block.`);
      }
      tokens.push({ value: line.slice(start, i), quoted: false });
    } else {
      const start = i;
      while (i < len && !/\s/.test(line[i])) i += 1;
      tokens.push({ value: line.slice(start, i), quoted: false });
    }
  }

  return tokens;
}

function parseScalarToken(tok: Token): unknown {
  if (tok.quoted) return tok.value;
  if (tok.value === 'true') return true;
  if (tok.value === 'false') return false;
  if (tok.value === 'null') return null;
  if (tok.value.startsWith('{') || tok.value.startsWith('[')) {
    return JSON.parse(tok.value);
  }
  if (/^-?\d+(\.\d+)?$/.test(tok.value)) {
    return Number(tok.value);
  }
  return tok.value;
}

const THEME_PRESETS: Record<string, Record<string, unknown>> = {
  minimal: {
    mode: 'light',
    primaryColor: '#18181b',
    accentColor: '#71717a',
    backgroundColor: '#fafafa',
    surfaceColor: '#ffffff',
    textColor: '#09090b',
    borderRadius: 6,
  },
  modern: {
    mode: 'light',
    primaryColor: '#4f46e5',
    accentColor: '#06b6d4',
    backgroundColor: '#f8fafc',
    surfaceColor: '#ffffff',
    textColor: '#0f172a',
    borderRadius: 12,
  },
  luxury: {
    mode: 'dark',
    primaryColor: '#d4af37',
    accentColor: '#f59e0b',
    backgroundColor: '#09090b',
    surfaceColor: '#18181b',
    textColor: '#fafafa',
    borderRadius: 4,
  },
  classic: {
    mode: 'light',
    primaryColor: '#1e3a8a',
    accentColor: '#b45309',
    backgroundColor: '#f9fafb',
    surfaceColor: '#ffffff',
    textColor: '#111827',
    borderRadius: 8,
  },
  dark: {
    mode: 'dark',
    primaryColor: '#6366f1',
    accentColor: '#10b981',
    backgroundColor: '#0f172a',
    surfaceColor: '#1e293b',
    textColor: '#f8fafc',
    borderRadius: 10,
  },
  colorful: {
    mode: 'light',
    primaryColor: '#ec4899',
    accentColor: '#8b5cf6',
    backgroundColor: '#fdf2f8',
    surfaceColor: '#ffffff',
    textColor: '#1f2937',
    borderRadius: 16,
  },
  professional: {
    mode: 'light',
    primaryColor: '#0284c7',
    accentColor: '#0d9488',
    backgroundColor: '#f1f5f9',
    surfaceColor: '#ffffff',
    textColor: '#0f172a',
    borderRadius: 8,
  },
  mobile_first: {
    mode: 'light',
    primaryColor: '#059669',
    accentColor: '#10b981',
    backgroundColor: '#f8fafc',
    surfaceColor: '#ffffff',
    textColor: '#0f172a',
    borderRadius: 14,
  },
};

function snakeToCamel(key: string): string {
  return key.replace(/_([a-z])/g, (_, ch: string) => ch.toUpperCase());
}

export function parseCommandScript(input: string): ParseResult {
  const lines = input.split(/\r?\n/);
  const fencePattern = /^\s*(```+|~~~+)\s*(.*?)\s*$/;
  if (!lines.some(line => fencePattern.test(line))) return parseCommandText(input);

  const source = lines.map(() => '');
  let fence: { marker: string; line: number; isDsl: boolean } | undefined;
  let foundDsl = false;
  for (const [index, line] of lines.entries()) {
    const match = fencePattern.exec(line);
    if (!fence && match) {
      fence = { marker: match[1], line: index + 1, isDsl: /^dsl$/i.test(match[2]) };
      foundDsl ||= fence.isDsl;
    } else if (fence && match && !match[2] && match[1][0] === fence.marker[0] && match[1].length >= fence.marker.length) {
      fence = undefined;
    } else if (fence?.isDsl) {
      source[index] = line;
    }
  }

  if (fence?.isDsl || !foundDsl) {
    return {
      valid: false,
      commands: [],
      errors: [{ raw: '', line: fence?.line ?? 1, message: fence?.isDsl
        ? 'Unclosed DSL code block.'
        : 'Markdown must include a fenced dsl code block.' }],
    };
  }
  return parseCommandText(source.join('\n'));
}

export function formatCommandMarkdown(script: string, title = 'TemplateForge DSL'): string {
  const safeTitle = title.replace(/[\r\n]+/g, ' ').trim() || 'TemplateForge DSL';
  const normalized = script.replace(/\r\n/g, '\n').trim();
  let maxTicks = 2;
  for (const match of normalized.matchAll(/`+/g)) {
    if (match[0].length > maxTicks) maxTicks = match[0].length;
  }
  const fence = '`'.repeat(maxTicks + 1);
  return `# ${safeTitle}\n\n${fence}dsl\n${normalized}\n${fence}\n`;
}

export function parseCommandText(input: string): ParseResult {
  const lines = input.split(/\r?\n/);
  const commands: Command[] = [];
  const errors: ParseError[] = [];
  let activeCollectionId: string | null = null;
  let activePageName = 'Storefront';

  for (let idx = 0; idx < lines.length; idx += 1) {
    const lineNum = idx + 1;
    const raw = lines[idx].trim();
    if (!raw || raw.startsWith('#') || raw.startsWith('//')) continue;

    try {
      const tokens = tokenizeCommand(raw, () => {
        const next = lines[idx + 1];
        if (next === undefined || /^\s*[a-z_]+(?=\s|$)/i.test(next) && !/^\s*(?:true|false|null)\b/.test(next)) {
          return undefined;
        }
        idx += 1;
        return next;
      });
      if (tokens.length === 0) continue;
      const op = tokens[0].value.toUpperCase();

      let parsedObj: Record<string, unknown>;

      switch (op) {
        case 'SET_PRESENTATION':
        case 'LOOK': {
          if (tokens.length !== 2) throw new Error('LOOK syntax: LOOK cinematic|editorial|minimal');
          parsedObj = { operation: 'SET_PRESENTATION', presentation: tokens[1].value };
          break;
        }
        case 'SET_DEMO_PACK':
        case 'DEMO': {
          if (tokens.length < 2 || tokens.length > 3) throw new Error('DEMO syntax: DEMO <pack-id> [products JSON]');
          parsedObj = {
            operation: 'SET_DEMO_PACK', packId: tokens[1].value,
            products: tokens[2] && parseScalarToken(tokens[2]),
          };
          break;
        }
        case 'START_PROJECT':
        case 'START': {
          if (tokens.length < 2 || tokens.length > 3) throw new Error('START syntax: START <starter-id> ["App name"]');
          parsedObj = { operation: 'START_PROJECT', templateId: tokens[1].value, name: tokens[2]?.value };
          break;
        }
        case 'CREATE_STORE':
        case 'CREATE_APP': {
          if (tokens.length < 2) throw new Error(`${op} requires an app or store name.`);
          const cmd: Record<string, unknown> = { operation: 'CREATE_APP', name: tokens[1].value };
          let ptr = 2;
          while (ptr < tokens.length) {
            const kw = tokens[ptr].value.toUpperCase();
            if ((kw === 'DESCRIPTION' || kw === 'DESC') && tokens[ptr + 1]) {
              cmd.description = tokens[ptr + 1].value;
              ptr += 2;
            } else if (kw === 'CURRENCY' && tokens[ptr + 1]) {
              cmd.currency = tokens[ptr + 1].value;
              ptr += 2;
            } else {
              throw new Error(`Unexpected clause "${tokens[ptr].value}" in ${op}.`);
            }
          }
          parsedObj = cmd;
          break;
        }
        case 'USE': {
          if (tokens.length < 2) throw new Error('USE requires a template or theme identifier.');
          const target = tokens[1].value;
          if (target.startsWith('theme.')) {
            const presetName = target.slice('theme.'.length).toLowerCase().replace(/-/g, '_');
            const preset = THEME_PRESETS[presetName];
            if (!preset) {
              throw new Error(
                `Unknown theme preset "${target}". Available: ${Object.keys(THEME_PRESETS)
                  .map((k) => `theme.${k}`)
                  .join(', ')}`,
              );
            }
            parsedObj = { operation: 'SET_THEME', ...preset };
          } else if (target.startsWith('page.')) {
            const pageSlug = target.slice('page.'.length);
            const prettyName = pageSlug
              .split(/[_-]/)
              .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
              .join(' ');
            activePageName = prettyName;
            parsedObj = { operation: 'ADD_PAGE', name: prettyName };
          } else {
            let pageTarget = activePageName;
            const cmd: Record<string, unknown> = {
              operation: 'ADD_TEMPLATE',
              templateId: target,
              page: pageTarget,
            };
            let ptr = 2;
            while (ptr < tokens.length) {
              const kw = tokens[ptr].value.toUpperCase();
              if ((kw === 'TO' || kw === 'ON') && tokens[ptr + 1]) {
                pageTarget = tokens[ptr + 1].value;
                cmd.page = pageTarget;
                ptr += 2;
              } else if (kw === 'AS' && tokens[ptr + 1]) {
                cmd.componentId = tokens[ptr + 1].value;
                ptr += 2;
              } else if ((kw === 'IN' || kw === 'PARENT') && tokens[ptr + 1]) {
                cmd.parentId = tokens[ptr + 1].value;
                ptr += 2;
              } else if (kw === 'WITH' && tokens[ptr + 1]) {
                cmd.props = JSON.parse(tokens[ptr + 1].value);
                ptr += 2;
              } else {
                throw new Error(`Unexpected clause "${tokens[ptr].value}" in USE.`);
              }
            }
            parsedObj = cmd;
          }
          break;
        }
        case 'ADD_PAGE': {
          if (tokens.length < 2) throw new Error('ADD_PAGE requires a page name.');
          activePageName = tokens[1].value;
          const cmd: Record<string, unknown> = {
            operation: 'ADD_PAGE',
            name: tokens[1].value,
          };
          let ptr = 2;
          while (ptr < tokens.length) {
            const kw = tokens[ptr].value.toUpperCase();
            if (kw === 'ICON' && tokens[ptr + 1]) {
              cmd.icon = tokens[ptr + 1].value;
              ptr += 2;
            } else if (kw === 'AS' && tokens[ptr + 1]) {
              cmd.pageId = tokens[ptr + 1].value;
              ptr += 2;
            } else {
              throw new Error(`Unexpected clause "${tokens[ptr].value}" in ADD_PAGE.`);
            }
          }
          parsedObj = cmd;
          break;
        }
        case 'REMOVE': {
          if (tokens.length < 2) throw new Error('REMOVE requires a component or template ID.');
          const target = tokens[1].value;
          if (target.startsWith('page.')) {
            parsedObj = { operation: 'REMOVE_PAGE', page: target.slice('page.'.length) };
          } else {
            parsedObj = { operation: 'REMOVE_TEMPLATE', componentId: target };
          }
          break;
        }
        case 'SET': {
          if (tokens.length < 3) {
            throw new Error('SET syntax: SET <key_or_component.property> <value>');
          }
          const key = tokens[1].value;
          const val =
            tokens.length === 4
              ? parseScalarToken(tokens[3])
              : parseScalarToken(tokens[2]);
          const propName = tokens.length === 4 ? tokens[2].value : null;

          if (!propName && (key === 'currency' || key === 'theme.currency')) {
            parsedObj = { operation: 'SET_THEME', currency: String(val) };
          } else if (!propName && (key === 'primary_color' || key === 'primaryColor' || key === 'theme.primaryColor')) {
            parsedObj = { operation: 'SET_THEME', primaryColor: String(val) };
          } else if (!propName && (key === 'accent_color' || key === 'accentColor' || key === 'theme.accentColor')) {
            parsedObj = { operation: 'SET_THEME', accentColor: String(val) };
          } else if (!propName && (key === 'mode' || key === 'theme.mode')) {
            parsedObj = { operation: 'SET_THEME', mode: String(val) };
          } else if (propName) {
            parsedObj = {
              operation: 'UPDATE_PROPERTY',
              componentId: key,
              property: snakeToCamel(propName),
              value: val,
            };
          } else {
            const lastDot = key.lastIndexOf('.');
            if (lastDot <= 0) {
              throw new Error(
                `SET target "${key}" must be currency, primary_color, or <componentOrTemplate>.<property>.`,
              );
            }
            const compTarget = key.slice(0, lastDot);
            const rawProp = key.slice(lastDot + 1);
            parsedObj = {
              operation: 'UPDATE_PROPERTY',
              componentId: compTarget,
              property: snakeToCamel(rawProp),
              value: val,
            };
          }
          break;
        }
        case 'MOVE': {
          // MOVE product.reviews BELOW product.detail  OR  MOVE comp_1 TO "Page" INDEX 0
          if (tokens.length >= 4 && ['BELOW', 'ABOVE', 'AFTER', 'BEFORE'].includes(tokens[2].value.toUpperCase())) {
            const pos = tokens[2].value.toUpperCase();
            parsedObj = {
              operation: 'MOVE_TEMPLATE',
              componentId: tokens[1].value,
              index: pos === 'ABOVE' || pos === 'BEFORE' ? 0 : 10,
            };
          } else {
            if (tokens.length < 4) {
              throw new Error('MOVE syntax: MOVE "<id>" TO "<page>" [INDEX n] or MOVE <id> BELOW <target>');
            }
            const cmd: Record<string, unknown> = {
              operation: 'MOVE_TEMPLATE',
              componentId: tokens[1].value,
            };
            let ptr = 2;
            while (ptr < tokens.length) {
              const kw = tokens[ptr].value.toUpperCase();
              if (kw === 'TO' && tokens[ptr + 1]) {
                cmd.targetPage = tokens[ptr + 1].value;
                ptr += 2;
              } else if (kw === 'PARENT' && tokens[ptr + 1]) {
                cmd.targetParentId = tokens[ptr + 1].value === 'null' ? null : tokens[ptr + 1].value;
                ptr += 2;
              } else if (kw === 'INDEX' && tokens[ptr + 1]) {
                cmd.index = Number(tokens[ptr + 1].value);
                ptr += 2;
              } else {
                throw new Error(`Unexpected clause "${tokens[ptr].value}" in MOVE.`);
              }
            }
            parsedObj = cmd;
          }
          break;
        }
        case 'CONNECT': {
          // CONNECT checkout.standard TO cart.standard  OR  CONNECT comp TO collection
          if (tokens.length < 4 || tokens[2].value.toUpperCase() !== 'TO') {
            throw new Error('CONNECT syntax: CONNECT <source> TO <target>');
          }
          parsedObj = {
            operation: 'CONNECT_DATA',
            componentId: tokens[1].value,
            dataBinding: { collectionId: tokens[3].value },
          };
          break;
        }
        case 'REMOVE_PAGE': {
          if (tokens.length < 2) throw new Error('REMOVE_PAGE requires a page name or ID.');
          parsedObj = { operation: 'REMOVE_PAGE', page: tokens[1].value };
          break;
        }
        case 'RENAME_PAGE': {
          if (tokens.length === 3) {
            activePageName = tokens[2].value;
            parsedObj = { operation: 'RENAME_PAGE', page: tokens[1].value, newName: tokens[2].value };
          } else if (tokens.length >= 4 && tokens[2].value.toUpperCase() === 'TO') {
            activePageName = tokens[3].value;
            parsedObj = { operation: 'RENAME_PAGE', page: tokens[1].value, newName: tokens[3].value };
          } else {
            throw new Error('RENAME_PAGE syntax: RENAME_PAGE "Old" TO "New"');
          }
          break;
        }
        case 'ADD_TEMPLATE': {
          if (tokens.length < 4 || tokens[2].value.toUpperCase() !== 'TO') {
            throw new Error('ADD_TEMPLATE syntax: ADD_TEMPLATE "<templateId>" TO "<page>"');
          }
          const cmd: Record<string, unknown> = {
            operation: 'ADD_TEMPLATE',
            templateId: tokens[1].value,
            page: tokens[3].value,
          };
          let ptr = 4;
          while (ptr < tokens.length) {
            const kw = tokens[ptr].value.toUpperCase();
            if (kw === 'AS' && tokens[ptr + 1]) {
              cmd.componentId = tokens[ptr + 1].value;
              ptr += 2;
            } else if ((kw === 'IN' || kw === 'PARENT') && tokens[ptr + 1]) {
              cmd.parentId = tokens[ptr + 1].value;
              ptr += 2;
            } else if (kw === 'INDEX' && tokens[ptr + 1]) {
              cmd.index = Number(tokens[ptr + 1].value);
              ptr += 2;
            } else if (kw === 'WITH' && tokens[ptr + 1]) {
              cmd.props = JSON.parse(tokens[ptr + 1].value);
              ptr += 2;
            } else {
              throw new Error(`Unexpected clause "${tokens[ptr].value}" in ADD_TEMPLATE.`);
            }
          }
          parsedObj = cmd;
          break;
        }
        case 'REMOVE_TEMPLATE': {
          if (tokens.length < 2) throw new Error('REMOVE_TEMPLATE requires a component ID.');
          parsedObj = { operation: 'REMOVE_TEMPLATE', componentId: tokens[1].value };
          break;
        }
        case 'MOVE_TEMPLATE': {
          if (tokens.length < 4) {
            throw new Error('MOVE_TEMPLATE syntax: MOVE_TEMPLATE "<id>" TO "<page>" [PARENT "<id>"] [INDEX n]');
          }
          const cmd: Record<string, unknown> = {
            operation: 'MOVE_TEMPLATE',
            componentId: tokens[1].value,
          };
          let ptr = 2;
          while (ptr < tokens.length) {
            const kw = tokens[ptr].value.toUpperCase();
            if (kw === 'TO' && tokens[ptr + 1]) {
              cmd.targetPage = tokens[ptr + 1].value;
              ptr += 2;
            } else if (kw === 'PARENT' && tokens[ptr + 1]) {
              cmd.targetParentId = tokens[ptr + 1].value === 'null' ? null : tokens[ptr + 1].value;
              ptr += 2;
            } else if (kw === 'INDEX' && tokens[ptr + 1]) {
              cmd.index = Number(tokens[ptr + 1].value);
              ptr += 2;
            } else {
              throw new Error(`Unexpected clause "${tokens[ptr].value}" in MOVE_TEMPLATE.`);
            }
          }
          parsedObj = cmd;
          break;
        }
        case 'UPDATE_PROPERTY': {
          if (tokens.length < 4) {
            throw new Error('UPDATE_PROPERTY syntax: UPDATE_PROPERTY "<componentId>" <property> <value>');
          }
          parsedObj = {
            operation: 'UPDATE_PROPERTY',
            componentId: tokens[1].value,
            property: tokens[2].value,
            value: parseScalarToken(tokens[3]),
          };
          break;
        }
        case 'CONNECT_DATA': {
          if (tokens.length < 4 || tokens[2].value.toUpperCase() !== 'TO') {
            throw new Error('CONNECT_DATA syntax: CONNECT_DATA "<componentId>" TO "<collectionId>"');
          }
          const binding: Record<string, unknown> = { collectionId: tokens[3].value };
          let ptr = 4;
          while (ptr < tokens.length) {
            const kw = tokens[ptr].value.toUpperCase();
            if (kw === 'FIELD' && tokens[ptr + 1]) {
              binding.field = tokens[ptr + 1].value;
              ptr += 2;
            } else if (kw === 'AGG' && tokens[ptr + 1]) {
              binding.aggregation = tokens[ptr + 1].value;
              ptr += 2;
            } else if (kw === 'GROUP_BY' && tokens[ptr + 1]) {
              binding.groupByField = tokens[ptr + 1].value;
              ptr += 2;
            } else if (kw === 'FILTER' && tokens[ptr + 1]) {
              Object.assign(binding, JSON.parse(tokens[ptr + 1].value));
              ptr += 2;
            } else {
              throw new Error(`Unexpected clause "${tokens[ptr].value}" in CONNECT_DATA.`);
            }
          }
          parsedObj = {
            operation: 'CONNECT_DATA',
            componentId: tokens[1].value,
            dataBinding: binding,
          };
          break;
        }
        case 'CONNECT_ACTION': {
          // CONNECT_ACTION "btn_1" ON "onClick" DO "action.navigate" WITH {"page":"Dashboard"}
          if (
            tokens.length < 6 ||
            tokens[2].value.toUpperCase() !== 'ON' ||
            tokens[4].value.toUpperCase() !== 'DO'
          ) {
            throw new Error(
              'CONNECT_ACTION syntax: CONNECT_ACTION "<componentId>" ON "<event>" DO "<actionType>" [WITH <json>]',
            );
          }
          const params =
            tokens[6] && tokens[6].value.toUpperCase() === 'WITH' && tokens[7]
              ? JSON.parse(tokens[7].value)
              : {};
          parsedObj = {
            operation: 'CONNECT_ACTION',
            componentId: tokens[1].value,
            event: tokens[3].value,
            actions: [
              {
                id: `act_${lineNum}`,
                type: tokens[5].value,
                params,
              },
            ],
          };
          break;
        }
        case 'SET_THEME': {
          if (tokens.length < 2) throw new Error('SET_THEME requires "light" or "dark" or key=value pairs.');
          const cmd: Record<string, unknown> = { operation: 'SET_THEME' };
          if (tokens.length === 2 && !tokens[1].value.includes('=')) {
            cmd.mode = tokens[1].value;
          } else if (tokens.length === 3 && tokens[1].value.toLowerCase() === 'mode') {
            cmd.mode = tokens[2].value;
          } else {
            for (let p = 1; p < tokens.length; p += 1) {
              const kv = tokens[p].value;
              const eq = kv.indexOf('=');
              if (eq === -1) throw new Error(`Expected key=value in SET_THEME, got "${kv}"`);
              const k = kv.slice(0, eq);
              const v = kv.slice(eq + 1).replace(/^["']|["']$/g, '');
              cmd[k] = k === 'borderRadius' ? Number(v) : v;
            }
          }
          parsedObj = cmd;
          break;
        }
        case 'SET_PRIMARY_COLOR': {
          if (tokens.length < 2) throw new Error('SET_PRIMARY_COLOR requires a color.');
          parsedObj = { operation: 'SET_THEME', primaryColor: tokens[1].value };
          break;
        }
        case 'SET_CURRENCY': {
          if (tokens.length < 2) throw new Error('SET_CURRENCY requires a currency code.');
          parsedObj = { operation: 'SET_THEME', currency: tokens[1].value };
          break;
        }
        case 'ENABLE':
        case 'ENABLE_FEATURE': {
          if (tokens.length < 2) throw new Error('ENABLE requires a feature name.');
          parsedObj = { operation: 'ENABLE_FEATURE', feature: tokens[1].value };
          break;
        }
        case 'DISABLE':
        case 'DISABLE_FEATURE': {
          if (tokens.length < 2) throw new Error('DISABLE requires a feature name.');
          parsedObj = { operation: 'DISABLE_FEATURE', feature: tokens[1].value };
          break;
        }
        case 'OPTIONS': {
          const target = tokens[1]?.value.split('.');
          if (tokens.length !== 3 || target?.length !== 2) {
            throw new Error('OPTIONS syntax: OPTIONS <collection.field> <JSON string array>');
          }
          parsedObj = { operation: 'SET_FIELD_OPTIONS', collectionId: target[0], field: target[1], options: parseScalarToken(tokens[2]) };
          break;
        }
        case 'SET_SEED':
        case 'SEED': {
          if (tokens.length !== 3) throw new Error('SEED syntax: SEED <collection-id> <JSON array>');
          parsedObj = { operation: 'SET_SEED', collectionId: tokens[1].value, records: parseScalarToken(tokens[2]) };
          break;
        }
        case 'COLLECTION': {
          if (tokens.length < 2) throw new Error('COLLECTION requires an identifier.');
          activeCollectionId = tokens[1].value;
          parsedObj = {
            operation: 'ADD_COLLECTION',
            id: activeCollectionId,
            name: tokens[2]?.value || activeCollectionId,
            fields: [{ name: 'id', label: 'ID', type: 'string', required: true }],
          };
          break;
        }
        case 'FIELD': {
          if (tokens.length < 3) {
            throw new Error('FIELD syntax: FIELD <name> <string|number|boolean|date|select|relation> [REQUIRED] [LABEL "<label>"] [WITH <json>]');
          }
          const fieldName = tokens[1].value;
          const fieldType = tokens[2].value as FieldType;
          const fieldObj: Record<string, unknown> = {
            name: fieldName,
            label: fieldName.charAt(0).toUpperCase() + fieldName.slice(1),
            type: fieldType,
          };
          let targetCollection = activeCollectionId;
          let ptr = 3;
          while (ptr < tokens.length) {
            const kw = tokens[ptr].value.toUpperCase();
            if (kw === 'REQUIRED') {
              fieldObj.required = true;
              ptr += 1;
            } else if (kw === 'LABEL' && tokens[ptr + 1]) {
              fieldObj.label = tokens[ptr + 1].value;
              ptr += 2;
            } else if (kw === 'WITH' && tokens[ptr + 1]) {
              const extra = JSON.parse(tokens[ptr + 1].value);
              if (extra && typeof extra === 'object' && !Array.isArray(extra)) {
                Object.assign(fieldObj, extra);
              }
              ptr += 2;
            } else if (kw === 'ON' && tokens[ptr + 1]) {
              targetCollection = tokens[ptr + 1].value;
              ptr += 2;
            } else {
              throw new Error(`Unexpected clause "${tokens[ptr].value}" in FIELD.`);
            }
          }
          if (!targetCollection) {
            throw new Error('FIELD must follow a COLLECTION declaration.');
          }
          parsedObj = {
            operation: 'ADD_FIELD',
            collectionId: targetCollection,
            field: fieldObj,
          };
          break;
        }
        case 'REMOVE_COLLECTION': {
          if (tokens.length < 2) throw new Error('REMOVE_COLLECTION requires a collection ID.');
          parsedObj = { operation: 'REMOVE_COLLECTION', collectionId: tokens[1].value };
          break;
        }
        default:
          throw new Error(`Unknown command "${tokens[0].value}".`);
      }

      const validated = CommandSchema.parse(parsedObj);
      commands.push(validated);
    } catch (err) {
      errors.push({
        line: lineNum,
        raw,
        message: err instanceof ZodError
          ? err.issues.map(issue => (issue.path.length ? issue.path.join('.') + ': ' : '') + issue.message).join('; ')
          : err instanceof Error ? err.message : String(err),
      });
    }
  }

  return {
    valid: errors.length === 0,
    commands,
    errors,
  };
}
