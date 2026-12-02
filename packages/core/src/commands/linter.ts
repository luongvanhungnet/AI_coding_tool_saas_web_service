import type { TemplateRegistry } from '../registry/registry.js';
import { Command } from './schema.js';
import { parseCommandScript } from './parser.js';
import { applyCommands } from './interpreter.js';
import { createEmptyProject, type Project } from '../schema/project.js';

function collectComponentIds(node: unknown, out: Set<string>): void {
  if (Array.isArray(node)) {
    for (const item of node) collectComponentIds(item, out);
  } else if (node && typeof node === 'object') {
    const record = node as Record<string, unknown>;
    if (typeof record.id === 'string' && typeof record.templateId === 'string') out.add(record.id);
    for (const value of Object.values(record)) collectComponentIds(value, out);
  }
}

export type LintRuleCode =
  | 'DSL_SYNTAX_ERROR'
  | 'DSL_UNKNOWN_TEMPLATE'
  | 'DSL_INCOMPATIBLE_TEMPLATES'
  | 'DSL_DUPLICATE_SEED_ID'
  | 'DSL_UNRESOLVED_COMPONENT_REF'
  | 'DSL_SECRET_LITERAL_DETECTED';

export interface LintDiagnostic {
  code: LintRuleCode;
  line: number;
  message: string;
}

export interface LintResult {
  valid: boolean;
  errors: LintDiagnostic[];
  warnings: LintDiagnostic[];
}

const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/\bsk-[A-Za-z0-9_-]{16,}/, 'API key-like literal (sk-...)'],
  [/vnp_HashSecret/i, 'vnp_HashSecret reference'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/, 'JWT-like literal'],
];

/** Best-effort mapping of each parsed command to its source line. */
function locateCommands(script: string, expected: number): number[] {
  const lines = script.split(/\r?\n/);
  const found: number[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (!lines[i].trim()) continue;
    for (let span = 1; span <= 40 && i + span <= lines.length; span += 1) {
      const result = parseCommandScript(lines.slice(i, i + span).join('\n'));
      if (result.valid && result.commands.length === 1) {
        found.push(i + 1);
        i += span - 1;
        break;
      }
    }
  }
  return found.length === expected ? found : Array.from({ length: expected }, (_, n) => found[n] ?? 1);
}

export function lintCommandScript<T>(script: string, registry: TemplateRegistry<T>, baseProject?: Project): LintResult {
  const errors: LintDiagnostic[] = [];
  const warnings: LintDiagnostic[] = [];

  script.split(/\r?\n/).forEach((text, index) => {
    for (const [pattern, label] of SECRET_PATTERNS) {
      if (pattern.test(text)) {
        errors.push({ code: 'DSL_SECRET_LITERAL_DETECTED', line: index + 1, message: `Possible secret in DSL: ${label}.` });
      }
    }
  });

  const parsed = parseCommandScript(script);
  if (!parsed.valid) {
    for (const error of parsed.errors) {
      errors.push({ code: 'DSL_SYNTAX_ERROR', line: error.line, message: error.message });
    }
  } else {
    const lineOf = locateCommands(script, parsed.commands.length);
    const active: string[] = [];
    const components = new Set<string>();
    const seedIds = new Map<string, Set<string>>();
    const refs: Array<{ id: string; line: number }> = [];
    if (baseProject && !parsed.commands.some(command =>
      command.operation === 'CREATE_APP' || command.operation === 'START_PROJECT',
    )) {
      collectComponentIds(baseProject.pages, components);
    }

    parsed.commands.forEach((cmd: Command, i) => {
      const line = lineOf[i];
      switch (cmd.operation) {
        case 'ADD_TEMPLATE': {
          if (!registry.has(cmd.templateId)) {
            errors.push({ code: 'DSL_UNKNOWN_TEMPLATE', line, message: `Unknown template "${cmd.templateId}".` });
          } else {
            const check = registry.checkCompatibility(active, cmd.templateId);
            for (const conflict of check.conflicts) {
              errors.push({ code: 'DSL_INCOMPATIBLE_TEMPLATES', line, message: conflict });
            }
            active.push(registry.resolveId(cmd.templateId) ?? cmd.templateId);
          }
          if (cmd.parentId) refs.push({ id: cmd.parentId, line });
          if (cmd.componentId) components.add(cmd.componentId);
          break;
        }
        case 'START_PROJECT':
        case 'CREATE_APP': {
          // Project templates create components with implicit IDs; discover them via a pure in-memory apply.
          const result = applyCommands(createEmptyProject(), [cmd], registry);
          if (result.ok) collectComponentIds(result.project, components);
          break;
        }
        case 'REMOVE_TEMPLATE':
        case 'UPDATE_PROPERTY':
        case 'CONNECT_DATA':
        case 'CONNECT_ACTION':
          refs.push({ id: cmd.componentId, line });
          break;
        case 'MOVE_TEMPLATE':
          refs.push({ id: cmd.componentId, line });
          if (cmd.targetParentId) refs.push({ id: cmd.targetParentId, line });
          break;
        case 'SET_SEED': {
          const ids = seedIds.get(cmd.collectionId) ?? new Set<string>();
          const local = new Set<string>();
          for (const record of cmd.records) {
            if (local.has(record.id)) {
              errors.push({ code: 'DSL_DUPLICATE_SEED_ID', line, message: `Duplicate seed record ID "${record.id}" in "${cmd.collectionId}".` });
            }
            local.add(record.id);
          }
          seedIds.set(cmd.collectionId, local);
          void ids;
          break;
        }
        default:
          break;
      }
    });

    for (const ref of refs) {
      if (!components.has(ref.id)) {
        errors.push({ code: 'DSL_UNRESOLVED_COMPONENT_REF', line: ref.line, message: `Component "${ref.id}" is not defined by an earlier ADD_TEMPLATE with an explicit component ID.` });
      }
    }
  }

  errors.sort((a, b) => a.line - b.line);
  return { valid: errors.length === 0, errors, warnings };
}
