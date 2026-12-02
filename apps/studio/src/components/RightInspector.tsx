import React, { useState } from 'react';
import { Plus, Trash2, Zap } from 'lucide-react';
import {
  ActionType,
  ComponentInstance,
  EventType,
  PropertySchema,
  ValidationRule,
} from '@templateforge/core';
import { defaultRegistry } from '@templateforge/templates';
import { useStudioStore } from '../store/useStudioStore';

const EVENT_TYPES: EventType[] = ['onClick', 'onSubmit', 'onChange', 'onRowClick', 'onDelete', 'onToggle', 'onLoad'];
const ACTION_TYPES: ActionType[] = [
  'action.navigate',
  'action.open_modal',
  'action.close_modal',
  'action.create_record',
  'action.update_record',
  'action.delete_record',
  'action.read_records',
  'action.show_notification',
  'action.update_variable',
  'action.calculate_sum',
  'action.calculate_average',
  'action.export_data',
];

export const RightInspector: React.FC = () => {
  const {
    history,
    selectedPageId,
    selectedComponentId,
    dispatchCommands,
    commitProjectUpdate,
  } = useStudioStore();

  const project = history.present;
  const page = project.pages.find((p) => p.id === selectedPageId) ?? project.pages[0];
  const comp: ComponentInstance | undefined = selectedComponentId
    ? page?.components[selectedComponentId]
    : undefined;

  const [section, setSection] = useState<'props' | 'style' | 'data' | 'events'>('props');
  const [newActionEvent, setNewActionEvent] = useState<EventType>('onClick');
  const [newActionType, setNewActionType] = useState<ActionType>('action.show_notification');
  const [newActionParamKey, setNewActionParamKey] = useState('message');
  const [newActionParamVal, setNewActionParamVal] = useState('Saved successfully!');

  if (!comp) {
    return (
      <aside className="w-full md:w-80 bg-slate-900 border-l border-slate-800 p-4 flex flex-col justify-center items-center text-center text-slate-500 text-xs shrink-0">
        <div className="font-semibold text-slate-300 mb-1">Property Inspector</div>
        <p>Select any component on the canvas to edit its properties, styles, data bindings, or actions.</p>
      </aside>
    );
  }

  const manifest = defaultRegistry.getManifest(comp.templateId);
  const propSchemas = manifest?.properties || {};
  const selectedCollectionId =
    comp.dataBinding?.collectionId ||
    String(comp.props.collectionId || '') ||
    project.collections[0]?.id ||
    '';
  const selectedCollection = project.collections.find((c) => c.id === selectedCollectionId);

  const updateProp = (key: string, value: unknown) => {
    dispatchCommands([
      { operation: 'UPDATE_PROPERTY', componentId: comp.id, property: key, value },
    ]);
  };

  const renderSchemaField = (key: string, schema: PropertySchema) => {
    const val = comp.props[key] ?? schema.default;
    const testId = `prop-input-${key}`;

    switch (schema.type) {
      case 'boolean':
        return (
          <label key={key} className="flex items-center justify-between gap-2 py-1 text-xs">
            <span className="text-slate-300">{schema.label}</span>
            <input
              data-testid={testId}
              type="checkbox"
              checked={Boolean(val)}
              onChange={(e) => updateProp(key, e.target.checked)}
              className="w-4 h-4 accent-blue-600"
            />
          </label>
        );
      case 'number':
        return (
          <label key={key} className="flex flex-col gap-1 text-xs">
            <span className="text-slate-400">{schema.label}</span>
            <input
              data-testid={testId}
              type="number"
              min={schema.min}
              max={schema.max}
              value={val === undefined || val === null ? '' : Number(val)}
              onChange={(e) => updateProp(key, Number(e.target.value))}
              className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-100"
            />
          </label>
        );
      case 'color':
        return (
          <label key={key} className="flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-400">{schema.label}</span>
            <div className="flex items-center gap-2">
              <input
                data-testid={testId}
                type="color"
                value={String(val || '#2563EB')}
                onChange={(e) => updateProp(key, e.target.value)}
                className="w-8 h-7 rounded bg-transparent border border-slate-700 cursor-pointer"
              />
              <span className="font-mono text-[11px] text-slate-400">{String(val)}</span>
            </div>
          </label>
        );
      case 'select':
        return (
          <label key={key} className="flex flex-col gap-1 text-xs">
            <span className="text-slate-400">{schema.label}</span>
            <select
              data-testid={testId}
              value={String(val ?? '')}
              onChange={(e) => updateProp(key, e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-100"
            >
              {(schema.options || []).map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        );
      case 'collection':
        return (
          <label key={key} className="flex flex-col gap-1 text-xs">
            <span className="text-slate-400">{schema.label}</span>
            <select
              data-testid={testId}
              value={String(val ?? '')}
              onChange={(e) => updateProp(key, e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-100"
            >
              <option value="">-- Select Collection --</option>
              {project.collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.id})
                </option>
              ))}
            </select>
          </label>
        );
      case 'field':
        return (
          <label key={key} className="flex flex-col gap-1 text-xs">
            <span className="text-slate-400">{schema.label}</span>
            {selectedCollection ? (
              <select
                data-testid={testId}
                value={String(val ?? '')}
                onChange={(e) => updateProp(key, e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-100"
              >
                <option value="">-- Select Field --</option>
                {selectedCollection.fields.map((f) => (
                  <option key={f.name} value={f.name}>
                    {f.label} ({f.name})
                  </option>
                ))}
              </select>
            ) : (
              <input
                data-testid={testId}
                type="text"
                value={String(val ?? '')}
                onChange={(e) => updateProp(key, e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-100"
              />
            )}
          </label>
        );
      case 'page':
        return (
          <label key={key} className="flex flex-col gap-1 text-xs">
            <span className="text-slate-400">{schema.label}</span>
            <select
              data-testid={testId}
              value={String(val ?? '')}
              onChange={(e) => updateProp(key, e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-100"
            >
              <option value="">-- None --</option>
              {project.pages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        );
      case 'textarea':
        return (
          <label key={key} className="flex flex-col gap-1 text-xs">
            <span className="text-slate-400">{schema.label}</span>
            <textarea
              data-testid={testId}
              rows={3}
              value={String(val ?? '')}
              onChange={(e) => updateProp(key, e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-100"
            />
          </label>
        );
      default:
        return (
          <label key={key} className="flex flex-col gap-1 text-xs">
            <span className="text-slate-400">{schema.label}</span>
            <input
              data-testid={testId}
              type="text"
              value={String(val ?? '')}
              onChange={(e) => updateProp(key, e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-100"
            />
          </label>
        );
    }
  };

  return (
    <aside
      data-testid="right-inspector"
      className="w-full md:w-80 bg-slate-900 border-l border-slate-800 flex flex-col h-full shrink-0"
    >
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-slate-800 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-bold text-white truncate">
            {manifest?.name || comp.templateId}
          </div>
          <div className="text-[10px] font-mono text-slate-400 truncate">
            {comp.id} · v{comp.templateVersion}
          </div>
        </div>
        <button
          type="button"
          aria-label="Remove component"
          onClick={() => dispatchCommands([{ operation: 'REMOVE_TEMPLATE', componentId: comp.id }])}
          className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/10"
          title="Remove component"
        >
          <Trash2 size={14} aria-hidden="true" />
        </button>
      </div>

      {/* Sub-tabs */}
      <div className="grid grid-cols-4 border-b border-slate-800 text-[11px] font-medium">
        {[
          { id: 'props', label: 'Props' },
          { id: 'style', label: 'Style' },
          { id: 'data', label: 'Data' },
          { id: 'events', label: 'Actions' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            aria-pressed={section === t.id}
            onClick={() => setSection(t.id as any)}
            className={`py-2 border-b-2 transition ${
              section === t.id
                ? 'border-blue-500 text-blue-400 bg-slate-800/40'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 flex flex-col gap-3">
        {section === 'props' && (
          <>
            {Object.keys(propSchemas).length === 0 ? (
              <div className="text-xs text-slate-500">No template properties declared.</div>
            ) : (
              Object.entries(propSchemas).map(([k, s]) => renderSchemaField(k, s))
            )}
          </>
        )}

        {section === 'style' && (
          <div className="flex flex-col gap-2.5">
            {[
              { key: 'style.color', label: 'Text Color', placeholder: '#0F172A' },
              { key: 'style.background', label: 'Background', placeholder: '#FFFFFF' },
              { key: 'style.fontSize', label: 'Font Size', placeholder: '14px' },
              { key: 'style.width', label: 'Width', placeholder: '100%' },
              { key: 'style.height', label: 'Height', placeholder: 'auto' },
              { key: 'style.margin', label: 'Margin', placeholder: '0px' },
              { key: 'style.padding', label: 'Padding', placeholder: '16px' },
              { key: 'style.border', label: 'Border', placeholder: '1px solid #cbd5e1' },
            ].map((item) => {
              const sKey = item.key.slice('style.'.length) as keyof typeof comp.style;
              return (
                <label key={item.key} className="flex flex-col gap-1 text-xs">
                  <span className="text-slate-400">{item.label}</span>
                  <input
                    type="text"
                    placeholder={item.placeholder}
                    value={String(comp.style[sKey] ?? '')}
                    onChange={(e) => updateProp(item.key, e.target.value || undefined)}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-100"
                  />
                </label>
              );
            })}
          </div>
        )}

        {section === 'data' && (
          <div className="flex flex-col gap-3 text-xs">
            <label className="flex flex-col gap-1">
              <span className="text-slate-400">Bind Collection</span>
              <select
                value={comp.dataBinding?.collectionId || ''}
                onChange={(e) =>
                  dispatchCommands([
                    {
                      operation: 'CONNECT_DATA',
                      componentId: comp.id,
                      dataBinding: {
                        ...(comp.dataBinding || {}),
                        collectionId: e.target.value || undefined,
                      },
                    },
                  ])
                }
                className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-100"
              >
                <option value="">-- Unbound --</option>
                {project.collections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.id})
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-slate-400">Bind Field</span>
              <input
                type="text"
                placeholder="e.g. amount"
                value={comp.dataBinding?.field || ''}
                onChange={(e) =>
                  dispatchCommands([
                    {
                      operation: 'CONNECT_DATA',
                      componentId: comp.id,
                      dataBinding: {
                        ...(comp.dataBinding || {}),
                        field: e.target.value || undefined,
                      },
                    },
                  ])
                }
                className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-100"
              />
            </label>

            <label className="flex flex-col gap-1">
              <span className="text-slate-400">Aggregation</span>
              <select
                value={comp.dataBinding?.aggregation || ''}
                onChange={(e) =>
                  dispatchCommands([
                    {
                      operation: 'CONNECT_DATA',
                      componentId: comp.id,
                      dataBinding: {
                        ...(comp.dataBinding || {}),
                        aggregation: (e.target.value || undefined) as any,
                      },
                    },
                  ])
                }
                className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-100"
              >
                <option value="">None</option>
                <option value="sum">Sum</option>
                <option value="avg">Average</option>
                <option value="count">Count</option>
                <option value="min">Min</option>
                <option value="max">Max</option>
              </select>
            </label>

            <div className="border-t border-slate-800 pt-2">
              <div className="font-semibold text-slate-300 mb-1.5">Visibility Condition</div>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="text"
                  placeholder="Variable key"
                  value={comp.visibility?.leftKey || ''}
                  onChange={(e) =>
                    updateProp(
                      'visibility',
                      e.target.value
                        ? {
                            leftSource: 'variable',
                            leftKey: e.target.value,
                            operator: comp.visibility?.operator || 'isNotEmpty',
                            rightValue: comp.visibility?.rightValue ?? '',
                          }
                        : null,
                    )
                  }
                  className="px-2 py-1 rounded bg-slate-950 border border-slate-800 text-slate-100"
                />
                <select
                  value={comp.visibility?.operator || 'isNotEmpty'}
                  onChange={(e) =>
                    comp.visibility &&
                    updateProp('visibility', {
                      ...comp.visibility,
                      operator: e.target.value,
                    })
                  }
                  className="px-2 py-1 rounded bg-slate-950 border border-slate-800 text-slate-100"
                >
                  <option value="isNotEmpty">Is Not Empty</option>
                  <option value="isEmpty">Is Empty</option>
                  <option value="eq">Equals</option>
                  <option value="gt">Greater Than</option>
                </select>
              </div>
            </div>

            <div className="border-t border-slate-800 pt-2">
              <div className="flex items-center justify-between mb-1">
                <span className="font-semibold text-slate-300">Validation Rules</span>
                <button
                  type="button"
                  onClick={() => {
                    const next: ValidationRule[] = [
                      ...(comp.validation || []),
                      { rule: 'required', message: 'Field is required' },
                    ];
                    updateProp('validation', next);
                  }}
                  className="text-blue-400 hover:underline"
                >
                  + Add Rule
                </button>
              </div>
              {(comp.validation || []).map((vr, idx) => (
                <div key={idx} className="flex items-center justify-between gap-1 py-1 text-[11px]">
                  <span>
                    {vr.rule} {vr.value ?? ''}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      updateProp(
                        'validation',
                        (comp.validation || []).filter((_, i) => i !== idx),
                      )
                    }
                    className="text-red-400"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {section === 'events' && (
          <div className="flex flex-col gap-3 text-xs">
            <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 flex flex-col gap-2">
              <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                <Zap size={13} className="text-amber-400" /> Add Event Action
              </div>
              <select
                value={newActionEvent}
                onChange={(e) => setNewActionEvent(e.target.value as EventType)}
                className="px-2 py-1.5 rounded bg-slate-900 border border-slate-700 text-white"
              >
                {EVENT_TYPES.map((ev) => (
                  <option key={ev} value={ev}>
                    WHEN {ev}
                  </option>
                ))}
              </select>
              <select
                value={newActionType}
                onChange={(e) => {
                  const t = e.target.value as ActionType;
                  setNewActionType(t);
                  if (t === 'action.navigate') {
                    setNewActionParamKey('page');
                    setNewActionParamVal(project.pages[0]?.name || 'Dashboard');
                  } else if (t === 'action.show_notification') {
                    setNewActionParamKey('message');
                    setNewActionParamVal('Action completed!');
                  } else if (t.includes('record') || t.includes('calculate') || t === 'action.export_data') {
                    setNewActionParamKey('collectionId');
                    setNewActionParamVal(project.collections[0]?.id || 'expenses');
                  } else {
                    setNewActionParamKey('value');
                    setNewActionParamVal('');
                  }
                }}
                className="px-2 py-1.5 rounded bg-slate-900 border border-slate-700 text-white"
              >
                {ACTION_TYPES.map((act) => (
                  <option key={act} value={act}>
                    DO {act}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="text"
                  placeholder="Param key"
                  value={newActionParamKey}
                  onChange={(e) => setNewActionParamKey(e.target.value)}
                  className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-white"
                />
                <input
                  type="text"
                  placeholder="Param value"
                  value={newActionParamVal}
                  onChange={(e) => setNewActionParamVal(e.target.value)}
                  className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-white"
                />
              </div>
              <button
                type="button"
                onClick={() =>
                  dispatchCommands([
                    {
                      operation: 'CONNECT_ACTION',
                      componentId: comp.id,
                      event: newActionEvent,
                      actions: [
                        {
                          id: `act_${Date.now().toString(36)}`,
                          type: newActionType,
                          params: newActionParamKey ? { [newActionParamKey]: newActionParamVal } : {},
                        },
                      ],
                    },
                  ])
                }
                className="inline-flex items-center justify-center gap-1 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium"
              >
                <Plus size={13} /> Add Step
              </button>
            </div>

            {comp.events.length === 0 ? (
              <div className="text-slate-500 text-center py-3">No actions configured yet.</div>
            ) : (
              comp.events.map((ev) => (
                <div key={ev.id} className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 flex flex-col gap-1.5">
                  <div className="font-semibold text-blue-400">WHEN {ev.event}</div>
                  {ev.actions.map((step, idx) => (
                    <div key={step.id} className="flex items-center justify-between gap-2 bg-slate-900 px-2 py-1.5 rounded">
                      <div className="min-w-0 truncate">
                        <span className="text-slate-400 mr-1">{idx + 1}.</span>
                        <span className="text-slate-200">{step.type}</span>
                        <span className="text-slate-500 ml-1 text-[10px]">
                          {JSON.stringify(step.params)}
                        </span>
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove action ${step.type}`}
                        onClick={() =>
                          commitProjectUpdate((draft) => {
                            const p = draft.pages.find((pg) => pg.id === page.id);
                            const c = p?.components[comp.id];
                            const binding = c?.events.find((eb) => eb.id === ev.id);
                            if (binding) {
                              binding.actions = binding.actions.filter((a) => a.id !== step.id);
                              if (binding.actions.length === 0 && c) {
                                c.events = c.events.filter((eb) => eb.id !== ev.id);
                              }
                            }
                          })
                        }
                        className="text-red-400 text-[11px]"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
