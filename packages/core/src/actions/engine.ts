import type { ActionStep, SimpleCondition } from '../schema/project.js';
import type { RuntimeActionDispatcher } from '../registry/types.js';

export interface ConditionContext {
  variables: Record<string, unknown>;
  form?: Record<string, unknown>;
  payload?: Record<string, unknown>;
}

export function evaluateCondition(
  condition: SimpleCondition | undefined,
  ctx: ConditionContext,
): boolean {
  if (!condition) return true;

  let left: unknown;
  switch (condition.leftSource) {
    case 'variable':
      left = ctx.variables[condition.leftKey];
      break;
    case 'form':
      left = ctx.form?.[condition.leftKey];
      break;
    case 'field':
    case 'payload':
      left = ctx.payload?.[condition.leftKey];
      break;
  }

  const right = condition.rightValue;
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

export function executeActionSteps(
  steps: ActionStep[],
  runtime: RuntimeActionDispatcher,
  payload?: Record<string, unknown>,
  formId?: string,
): { executed: number; aborted: boolean; error?: string } {
  let executed = 0;

  for (const step of steps) {
    const formState = formId ? runtime.getFormState(formId) : payload;
    const variablesSnapshot: Record<string, unknown> = {};
    for (const key of Object.keys(runtime.project.variables)) {
      variablesSnapshot[key] = runtime.getVariable(key);
    }

    const shouldRun = evaluateCondition(step.condition, {
      variables: variablesSnapshot,
      form: formState,
      payload,
    });
    if (!shouldRun) continue;

    const p = step.params || {};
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
          ? { ...runtime.getFormState(sourceFormId), ...(typeof p.data === 'object' && p.data ? (p.data as Record<string, unknown>) : {}) }
          : { ...(payload || {}), ...(typeof p.data === 'object' && p.data ? (p.data as Record<string, unknown>) : {}) };
        const res = runtime.createRecord(collectionId, recordData);
        if (!res.ok) {
          runtime.showNotification(res.error || 'Validation failed.', 'error');
          return { executed, aborted: true, error: res.error };
        }
        if (sourceFormId) runtime.resetForm(sourceFormId);
        break;
      }
      case 'action.update_record': {
        const collectionId = String(p.collectionId || '');
        const recordId = String(p.recordId || payload?.id || '');
        const patch = (typeof p.data === 'object' && p.data ? p.data : payload) as Record<string, unknown>;
        if (collectionId && recordId) {
          const res = runtime.updateRecord(collectionId, recordId, patch || {});
          if (!res.ok) {
            runtime.showNotification(res.error || 'Update failed.', 'error');
            return { executed, aborted: true, error: res.error };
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
        if (collectionId) {
          const count = runtime.getRecords(collectionId).length;
          runtime.setVariable(targetVar, count);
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
        if (name) {
          runtime.setVariable(name, p.value);
        }
        break;
      }
      case 'action.calculate_sum': {
        const collectionId = String(p.collectionId || '');
        const field = String(p.field || '');
        const targetVar = String(p.variable || 'calculatedSum');
        if (collectionId && field) {
          const sum = runtime.aggregate(collectionId, field, 'sum');
          runtime.setVariable(targetVar, sum);
        }
        break;
      }
      case 'action.calculate_average': {
        const collectionId = String(p.collectionId || '');
        const field = String(p.field || '');
        const targetVar = String(p.variable || 'calculatedAvg');
        if (collectionId && field) {
          const avg = runtime.aggregate(collectionId, field, 'avg');
          runtime.setVariable(targetVar, avg);
        }
        break;
      }
      case 'action.export_data': {
        const collectionId = String(p.collectionId || '');
        if (collectionId) {
          const csv = runtime.exportCsv(collectionId);
          runtime.setVariable('lastExportCsv', csv);
          runtime.showNotification(`Exported ${collectionId} CSV (${csv.split('\n').length - 1} rows)`, 'info');
        }
        break;
      }
    }
    executed += 1;
  }

  return { executed, aborted: false };
}
