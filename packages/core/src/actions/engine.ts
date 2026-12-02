import type { ActionStep, SimpleCondition } from '../schema/project.js';
import type { RuntimeActionDispatcher } from '../registry/types.js';
import { FORBIDDEN_OBJECT_KEYS } from '../security/validators.js';

export const DEFAULT_ACTION_MAX_DEPTH = 16;
export const DEFAULT_ACTION_MAX_STEPS = 64;

export type ActionExecutionLimitKind = 'maxDepth' | 'maxSteps';
export type ActionTraceStatus = 'executed' | 'skipped' | 'aborted' | 'error';

export interface ActionTraceEntry {
  step: number;
  actionId: string;
  actionType: ActionStep['type'];
  target: string;
  durationMs: number;
  status: ActionTraceStatus;
  depth: number;
  error?: string;
}

export interface ActionExecutionOptions {
  maxDepth?: number;
  maxSteps?: number;
  trace?: boolean;
}

export interface ActionExecutionResult {
  executed: number;
  aborted: boolean;
  error?: string;
  trace?: ActionTraceEntry[];
}

export class ActionExecutionLimitError extends Error {
  readonly code: 'ACTION_MAX_DEPTH_EXCEEDED' | 'ACTION_MAX_STEPS_EXCEEDED';
  readonly limitType: ActionExecutionLimitKind;
  readonly limit: number;
  readonly actual: number;
  readonly trace?: ActionTraceEntry[];

  constructor(
    limitType: ActionExecutionLimitKind,
    limit: number,
    actual: number,
    trace?: ActionTraceEntry[],
  ) {
    const message =
      limitType === 'maxDepth'
        ? `Action execution exceeded maximum recursion depth (${actual} > ${limit})`
        : `Action execution exceeded maximum step count (${actual} > ${limit})`;
    super(message);
    this.name = 'ActionExecutionLimitError';
    this.code = limitType === 'maxDepth' ? 'ACTION_MAX_DEPTH_EXCEEDED' : 'ACTION_MAX_STEPS_EXCEEDED';
    this.limitType = limitType;
    this.limit = limit;
    this.actual = actual;
    if (trace) {
      this.trace = trace;
    }
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class UnsafeExpressionError extends Error {
  readonly code = 'UNSAFE_ACTION_EXPRESSION' as const;
  readonly expression: string;
  readonly key?: string;

  constructor(message: string, expression: string, key?: string) {
    super(message);
    this.name = 'UnsafeExpressionError';
    this.expression = expression;
    this.key = key;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export interface ConditionContext {
  variables: Record<string, unknown>;
  form?: Record<string, unknown>;
  payload?: Record<string, unknown>;
}

const IDENTIFIER_RE = /^[a-zA-Z0-9_$-]+/;
const INDEX_BRACKET_RE = /^(\d+)\]/;
const TEMPLATE_EXPR_RE = /\{\{([\s\S]*?)\}\}/g;

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function measureDurationMs(startMs: number): number {
  const delta = nowMs() - startMs;
  if (!Number.isFinite(delta) || delta < 0) return 0;
  return Number(delta.toFixed(3));
}

function normalizeLimit(value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.floor(value);
}

function assertSafeKeySegment(segment: string, expression: string): void {
  if (FORBIDDEN_OBJECT_KEYS.has(segment)) {
    throw new UnsafeExpressionError(
      `Forbidden prototype key "${segment}" in action expression "${expression}"`,
      expression,
      segment,
    );
  }
}

function parseSafePath(rawExpression: string): string[] {
  const expr = rawExpression.trim();
  if (!expr) {
    throw new UnsafeExpressionError('Empty action expression', rawExpression);
  }

  const segments: string[] = [];
  let i = 0;

  const firstMatch = IDENTIFIER_RE.exec(expr);
  if (!firstMatch) {
    throw new UnsafeExpressionError(
      `Unsupported syntax in action expression "${expr}"`,
      rawExpression,
    );
  }
  segments.push(firstMatch[0]);
  i += firstMatch[0].length;

  while (i < expr.length) {
    const ch = expr[i];
    if (ch === '.') {
      i += 1;
      const nextMatch = IDENTIFIER_RE.exec(expr.slice(i));
      if (!nextMatch) {
        throw new UnsafeExpressionError(
          `Invalid property access in action expression "${expr}"`,
          rawExpression,
        );
      }
      segments.push(nextMatch[0]);
      i += nextMatch[0].length;
    } else if (ch === '[') {
      i += 1;
      const quote = expr[i];
      if (quote === "'" || quote === '"') {
        i += 1;
        const closeIdx = expr.indexOf(quote, i);
        if (closeIdx === -1 || expr[closeIdx + 1] !== ']') {
          throw new UnsafeExpressionError(
            `Unterminated bracket key in action expression "${expr}"`,
            rawExpression,
          );
        }
        const key = expr.slice(i, closeIdx);
        if (!key) {
          throw new UnsafeExpressionError(
            `Empty bracket key in action expression "${expr}"`,
            rawExpression,
          );
        }
        segments.push(key);
        i = closeIdx + 2;
      } else {
        const idxMatch = INDEX_BRACKET_RE.exec(expr.slice(i));
        if (!idxMatch) {
          throw new UnsafeExpressionError(
            `Unsupported bracket expression in "${expr}"`,
            rawExpression,
          );
        }
        segments.push(idxMatch[1]);
        i += idxMatch[0].length;
      }
    } else {
      throw new UnsafeExpressionError(
        `Unsupported syntax in action expression "${expr}"`,
        rawExpression,
      );
    }
  }

  for (const segment of segments) {
    assertSafeKeySegment(segment, expr);
  }
  return segments;
}

function readOwnPath(root: unknown, segments: string[], expression: string): { found: boolean; value: unknown } {
  let current: unknown = root;
  for (const segment of segments) {
    assertSafeKeySegment(segment, expression);
    if (current === null || current === undefined || typeof current !== 'object') {
      return { found: false, value: undefined };
    }
    if (!Object.prototype.hasOwnProperty.call(current, segment)) {
      return { found: false, value: undefined };
    }
    current = (current as Record<string, unknown>)[segment];
  }
  return { found: true, value: current };
}

function resolveFromVariables(
  variables: Record<string, unknown>,
  segments: string[],
  expression: string,
  fallbackGetVariable?: (key: string) => unknown,
): { found: boolean; value: unknown } {
  const direct = readOwnPath(variables, segments, expression);
  if (direct.found) return direct;

  if (fallbackGetVariable && segments.length > 0) {
    const [rootKey, ...rest] = segments;
    assertSafeKeySegment(rootKey, expression);
    if (!(rootKey in Object.prototype)) {
      const val = fallbackGetVariable(rootKey);
      if (val !== undefined) {
        if (rest.length === 0) {
          return { found: true, value: val };
        }
        return readOwnPath(val, rest, expression);
      }
    }
  }

  return { found: false, value: undefined };
}

function resolveScopedExpression(
  expression: string,
  ctx: ConditionContext,
  fallbackGetVariable?: (key: string) => unknown,
): unknown {
  const segments = parseSafePath(expression);
  const [head, ...rest] = segments;

  if ((head === 'variables' || head === 'variable') && rest.length > 0) {
    return resolveFromVariables(ctx.variables, rest, expression, fallbackGetVariable).value;
  }
  if (head === 'form' && rest.length > 0) {
    return readOwnPath(ctx.form, rest, expression).value;
  }
  if ((head === 'payload' || head === 'field') && rest.length > 0) {
    return readOwnPath(ctx.payload, rest, expression).value;
  }

  const varRes = resolveFromVariables(ctx.variables, segments, expression, fallbackGetVariable);
  if (varRes.found) return varRes.value;

  const formRes = readOwnPath(ctx.form, segments, expression);
  if (formRes.found) return formRes.value;

  const payloadRes = readOwnPath(ctx.payload, segments, expression);
  if (payloadRes.found) return payloadRes.value;

  return undefined;
}

function interpolateTemplateInternal(
  template: string,
  ctx: ConditionContext,
  fallbackGetVariable?: (key: string) => unknown,
): string {
  if (!template.includes('{{')) return template;
  return template.replace(TEMPLATE_EXPR_RE, (_match, rawExpr: string) => {
    const resolved = resolveScopedExpression(rawExpr, ctx, fallbackGetVariable);
    if (resolved === undefined || resolved === null) return '';
    if (typeof resolved === 'object') {
      try {
        return JSON.stringify(resolved);
      } catch {
        return '';
      }
    }
    return String(resolved);
  });
}

export function interpolateTemplate(template: string, ctx: ConditionContext): string {
  return interpolateTemplateInternal(template, ctx);
}

function sanitizeAndInterpolateValue(
  value: unknown,
  ctx: ConditionContext,
  fallbackGetVariable?: (key: string) => unknown,
): unknown {
  if (typeof value === 'string') {
    return interpolateTemplateInternal(value, ctx, fallbackGetVariable);
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeAndInterpolateValue(item, ctx, fallbackGetVariable));
  }
  const src = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of Object.getOwnPropertyNames(src)) {
    assertSafeKeySegment(key, key);
    if (Object.prototype.propertyIsEnumerable.call(src, key)) {
      out[key] = sanitizeAndInterpolateValue(src[key], ctx, fallbackGetVariable);
    }
  }
  return out;
}

function assertSafeVariableName(name: string): void {
  if (!name) return;
  const trimmed = name.trim();
  if (!trimmed) return;
  for (const seg of parseSafePath(trimmed)) {
    assertSafeKeySegment(seg, trimmed);
  }
}

function evaluateConditionInternal(
  condition: SimpleCondition | undefined,
  ctx: ConditionContext,
  fallbackGetVariable?: (key: string) => unknown,
): boolean {
  if (!condition) return true;

  const segments = parseSafePath(condition.leftKey);
  let left: unknown;

  switch (condition.leftSource) {
    case 'variable': {
      if (
        segments.length === 1 &&
        Object.prototype.hasOwnProperty.call(ctx.variables, condition.leftKey)
      ) {
        left = ctx.variables[condition.leftKey];
      } else {
        left = resolveFromVariables(ctx.variables, segments, condition.leftKey, fallbackGetVariable).value;
      }
      break;
    }
    case 'form': {
      left = readOwnPath(ctx.form, segments, condition.leftKey).value;
      break;
    }
    case 'field':
    case 'payload': {
      left = readOwnPath(ctx.payload, segments, condition.leftKey).value;
      break;
    }
  }

  const rawRight = condition.rightValue;
  const right =
    typeof rawRight === 'string' && rawRight.includes('{{')
      ? interpolateTemplateInternal(rawRight, ctx, fallbackGetVariable)
      : rawRight;

  switch (condition.operator) {
    case 'eq':
      return String(left ?? '') === String(right ?? '');
    case 'neq':
      return String(left ?? '') !== String(right ?? '');
    case 'gt':
      return Number(left) > Number(right);
    case 'gte':
      return Number(left) >= Number(right);
    case 'lt':
      return Number(left) < Number(right);
    case 'lte':
      return Number(left) <= Number(right);
    case 'contains':
      return String(left ?? '').toLowerCase().includes(String(right ?? '').toLowerCase());
    case 'isEmpty':
      return left === undefined || left === null || String(left).trim() === '';
    case 'isNotEmpty':
      return left !== undefined && left !== null && String(left).trim() !== '';
    default:
      return true;
  }
}

export function evaluateCondition(
  condition: SimpleCondition | undefined,
  ctx: ConditionContext,
): boolean {
  return evaluateConditionInternal(condition, ctx);
}

function resolveActionTarget(step: ActionStep, params: Record<string, unknown>): string {
  switch (step.type) {
    case 'action.navigate':
      return String(params.page || params.target || '');
    case 'action.open_modal':
    case 'action.close_modal':
      return String(step.targetComponentId || params.modalId || '');
    case 'action.create_record':
    case 'action.update_record':
    case 'action.delete_record':
    case 'action.read_records':
    case 'action.calculate_sum':
    case 'action.calculate_average':
    case 'action.export_data':
      return String(params.collectionId || '');
    case 'action.update_variable':
      return String(params.variable || params.name || '');
    case 'action.show_notification':
      return String(step.targetComponentId || params.variant || 'notification');
    default:
      return String(step.targetComponentId || '');
  }
}

interface ActiveExecutionState {
  depth: number;
  totalSteps: number;
  maxDepth: number;
  maxSteps: number;
  trace?: ActionTraceEntry[];
  writtenVariables: Set<string>;
}

let activeExecution: ActiveExecutionState | null = null;

export function executeActionSteps(
  steps: ActionStep[],
  runtime: RuntimeActionDispatcher,
  payload?: Record<string, unknown>,
  formId?: string,
  options?: ActionExecutionOptions,
): ActionExecutionResult {
  const requestedMaxDepth = normalizeLimit(options?.maxDepth, DEFAULT_ACTION_MAX_DEPTH);
  const requestedMaxSteps = normalizeLimit(options?.maxSteps, DEFAULT_ACTION_MAX_STEPS);
  const wantTrace = Boolean(options?.trace);

  const isRoot = activeExecution === null;
  let prevDepth = 0;
  let prevMaxDepth = 0;
  let prevMaxSteps = 0;

  if (isRoot) {
    if (1 > requestedMaxDepth) {
      throw new ActionExecutionLimitError(
        'maxDepth',
        requestedMaxDepth,
        1,
        wantTrace ? [] : undefined,
      );
    }
    activeExecution = {
      depth: 1,
      totalSteps: 0,
      maxDepth: requestedMaxDepth,
      maxSteps: requestedMaxSteps,
      trace: wantTrace ? [] : undefined,
      writtenVariables: new Set<string>(),
    };
  } else {
    const state = activeExecution!;
    const nextDepth = state.depth + 1;
    const effectiveMaxDepth =
      options?.maxDepth !== undefined
        ? Math.min(state.maxDepth, requestedMaxDepth)
        : state.maxDepth;
    const effectiveMaxSteps =
      options?.maxSteps !== undefined
        ? Math.min(state.maxSteps, requestedMaxSteps)
        : state.maxSteps;

    if (nextDepth > effectiveMaxDepth) {
      throw new ActionExecutionLimitError(
        'maxDepth',
        effectiveMaxDepth,
        nextDepth,
        state.trace ? [...state.trace] : undefined,
      );
    }

    prevDepth = state.depth;
    prevMaxDepth = state.maxDepth;
    prevMaxSteps = state.maxSteps;

    state.depth = nextDepth;
    state.maxDepth = effectiveMaxDepth;
    state.maxSteps = effectiveMaxSteps;
    if (wantTrace && !state.trace) {
      state.trace = [];
    }
  }

  const state = activeExecution!;
  const safeGetVariable = (key: string): unknown => runtime.getVariable(key);
  let executed = 0;

  try {
    for (const step of steps) {
      const nextStepCount = state.totalSteps + 1;
      if (nextStepCount > state.maxSteps) {
        throw new ActionExecutionLimitError(
          'maxSteps',
          state.maxSteps,
          nextStepCount,
          state.trace ? [...state.trace] : undefined,
        );
      }
      state.totalSteps = nextStepCount;

      const startMs = nowMs();
      const rawParams = step.params || {};
      const traceEntry: ActionTraceEntry | undefined = state.trace
        ? {
            step: nextStepCount,
            actionId: step.id,
            actionType: step.type,
            target: resolveActionTarget(step, rawParams),
            durationMs: 0,
            status: 'executed',
            depth: state.depth,
          }
        : undefined;
      if (traceEntry && state.trace) {
        state.trace.push(traceEntry);
      }

      try {
        const formState = formId ? runtime.getFormState(formId) : payload;
        const variablesSnapshot: Record<string, unknown> = {};
        const declaredVariables = runtime.project?.variables || {};
        for (const key of Object.keys(declaredVariables)) {
          if (!FORBIDDEN_OBJECT_KEYS.has(key)) {
            variablesSnapshot[key] = runtime.getVariable(key);
          }
        }
        for (const key of state.writtenVariables) {
          if (!FORBIDDEN_OBJECT_KEYS.has(key)) {
            variablesSnapshot[key] = runtime.getVariable(key);
          }
        }

        const evalCtx: ConditionContext = {
          variables: variablesSnapshot,
          form: formState,
          payload,
        };

        const shouldRun = evaluateConditionInternal(step.condition, evalCtx, safeGetVariable);
        if (!shouldRun) {
          if (traceEntry) {
            traceEntry.status = 'skipped';
            traceEntry.durationMs = measureDurationMs(startMs);
          }
          continue;
        }

        const p = sanitizeAndInterpolateValue(rawParams, evalCtx, safeGetVariable) as Record<
          string,
          unknown
        >;
        if (traceEntry) {
          traceEntry.target = resolveActionTarget(step, p);
        }

        switch (step.type) {
          case 'action.navigate': {
            const target = String(p.page || p.target || '');
            if (target) runtime.navigate(target);
            break;
          }
          case 'action.open_modal': {
            const target = String(step.targetComponentId || p.modalId || '');
            if (target) runtime.openModal(target);
            break;
          }
          case 'action.close_modal': {
            const target = step.targetComponentId || (p.modalId ? String(p.modalId) : undefined);
            runtime.closeModal(target);
            break;
          }
          case 'action.create_record': {
            const collectionId = String(p.collectionId || '');
            const sourceFormId = p.formId ? String(p.formId) : formId;
            const recordData = sourceFormId
              ? {
                  ...runtime.getFormState(sourceFormId),
                  ...(typeof p.data === 'object' && p.data
                    ? (p.data as Record<string, unknown>)
                    : {}),
                }
              : {
                  ...(payload || {}),
                  ...(typeof p.data === 'object' && p.data
                    ? (p.data as Record<string, unknown>)
                    : {}),
                };
            const res = runtime.createRecord(collectionId, recordData);
            if (!res.ok) {
              runtime.showNotification(res.error || 'Validation failed.', 'error');
              if (traceEntry) {
                traceEntry.status = 'aborted';
                traceEntry.error = res.error;
                traceEntry.durationMs = measureDurationMs(startMs);
              }
              return {
                executed,
                aborted: true,
                error: res.error,
                ...(wantTrace ? { trace: state.trace } : {}),
              };
            }
            if (sourceFormId) runtime.resetForm(sourceFormId);
            break;
          }
          case 'action.update_record': {
            const collectionId = String(p.collectionId || '');
            const recordId = String(p.recordId || payload?.id || '');
            const patch = (
              typeof p.data === 'object' && p.data ? p.data : payload
            ) as Record<string, unknown>;
            if (collectionId && recordId) {
              const res = runtime.updateRecord(collectionId, recordId, patch || {});
              if (!res.ok) {
                runtime.showNotification(res.error || 'Update failed.', 'error');
                if (traceEntry) {
                  traceEntry.status = 'aborted';
                  traceEntry.error = res.error;
                  traceEntry.durationMs = measureDurationMs(startMs);
                }
                return {
                  executed,
                  aborted: true,
                  error: res.error,
                  ...(wantTrace ? { trace: state.trace } : {}),
                };
              }
            }
            break;
          }
          case 'action.delete_record': {
            const collectionId = String(p.collectionId || '');
            const recordId = String(p.recordId || payload?.id || '');
            if (collectionId && recordId) {
              runtime.deleteRecord(collectionId, recordId);
            }
            break;
          }
          case 'action.read_records': {
            const collectionId = String(p.collectionId || '');
            const targetVar = String(p.variable || 'recordsCount');
            assertSafeVariableName(targetVar);
            if (collectionId) {
              const count = runtime.getRecords(collectionId).length;
              runtime.setVariable(targetVar, count);
              state.writtenVariables.add(targetVar);
            }
            break;
          }
          case 'action.show_notification': {
            const message = String(p.message || 'Done');
            const variant = (p.variant as 'info' | 'success' | 'warning' | 'error') || 'success';
            runtime.showNotification(message, variant);
            break;
          }
          case 'action.update_variable': {
            const name = String(p.variable || p.name || '');
            assertSafeVariableName(name);
            if (name) {
              runtime.setVariable(name, p.value);
              state.writtenVariables.add(name);
            }
            break;
          }
          case 'action.calculate_sum': {
            const collectionId = String(p.collectionId || '');
            const field = String(p.field || '');
            const targetVar = String(p.variable || 'calculatedSum');
            assertSafeVariableName(targetVar);
            if (collectionId && field) {
              const sum = runtime.aggregate(collectionId, field, 'sum');
              runtime.setVariable(targetVar, sum);
              state.writtenVariables.add(targetVar);
            }
            break;
          }
          case 'action.calculate_average': {
            const collectionId = String(p.collectionId || '');
            const field = String(p.field || '');
            const targetVar = String(p.variable || 'calculatedAvg');
            assertSafeVariableName(targetVar);
            if (collectionId && field) {
              const avg = runtime.aggregate(collectionId, field, 'avg');
              runtime.setVariable(targetVar, avg);
              state.writtenVariables.add(targetVar);
            }
            break;
          }
          case 'action.export_data': {
            const collectionId = String(p.collectionId || '');
            if (collectionId) {
              const csv = runtime.exportCsv(collectionId);
              runtime.setVariable('lastExportCsv', csv);
              state.writtenVariables.add('lastExportCsv');
              runtime.showNotification(
                `Exported ${collectionId} CSV (${csv.split('\n').length - 1} rows)`,
                'info',
              );
            }
            break;
          }
        }

        executed += 1;
        if (traceEntry) {
          traceEntry.status = 'executed';
          traceEntry.durationMs = measureDurationMs(startMs);
        }
      } catch (err) {
        if (traceEntry) {
          traceEntry.status = 'error';
          traceEntry.error = err instanceof Error ? err.message : String(err);
          traceEntry.durationMs = measureDurationMs(startMs);
        }
        throw err;
      }
    }

    return {
      executed,
      aborted: false,
      ...(wantTrace ? { trace: state.trace } : {}),
    };
  } finally {
    if (isRoot) {
      activeExecution = null;
    } else if (activeExecution) {
      activeExecution.depth = prevDepth;
      activeExecution.maxDepth = prevMaxDepth;
      activeExecution.maxSteps = prevMaxSteps;
    }
  }
}
