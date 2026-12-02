import React, { useState } from 'react';
import { Database, Download, Plus, Trash2 } from 'lucide-react';
import type { FieldType } from '@templateforge/core';
import { useStudioStore } from '../store/useStudioStore';
import { downloadTextFile } from '../utils/download';

export const DataManager: React.FC = () => {
  const { history, dispatchCommands, commitProjectUpdate, notify } = useStudioStore();
  const project = history.present;
  const [activeColId, setActiveColId] = useState<string>(project.collections[0]?.id || '');
  const [newColName, setNewColName] = useState('');
  const [newFieldName, setNewFieldName] = useState('');
  const [newFieldType, setNewFieldType] = useState<FieldType>('string');
  const [newFieldRequired, setNewFieldRequired] = useState(false);
  const [newFieldOptions, setNewFieldOptions] = useState('Option A,Option B');
  const [newRowDraft, setNewRowDraft] = useState<Record<string, unknown>>({});

  const activeCol =
    project.collections.find((c) => c.id === activeColId) ?? project.collections[0];

  const handleCreateCollection = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newColName.trim();
    if (!cleanName) return;
    const id = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'items';
    const res = dispatchCommands([
      {
        operation: 'ADD_COLLECTION',
        id,
        name: cleanName,
        fields: [
          { name: 'id', label: 'ID', type: 'string' },
          { name: 'title', label: 'Title', type: 'string', required: true },
        ],
        seedData: [],
      },
    ]);
    if (res.ok) {
      setActiveColId(id);
      setNewColName('');
      notify(`Created collection "${cleanName}"`, 'success');
    }
  };

  const handleAddField = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCol || !newFieldName.trim()) return;
    const fname = newFieldName.trim().replace(/[^a-zA-Z0-9_]/g, '_');
    const options =
      newFieldType === 'select'
        ? newFieldOptions.split(',').map((s) => s.trim()).filter(Boolean)
        : undefined;
    dispatchCommands([
      {
        operation: 'ADD_FIELD',
        collectionId: activeCol.id,
        field: {
          name: fname,
          label: fname.charAt(0).toUpperCase() + fname.slice(1),
          type: newFieldType,
          required: newFieldRequired,
          ...(options ? { options } : {}),
        },
      },
    ]);
    setNewFieldName('');
  };

  const handleAddSeedRow = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCol) return;
    const row: Record<string, unknown> = {
      id: `seed_${Date.now().toString(36)}`,
    };
    for (const f of activeCol.fields) {
      if (f.name === 'id') continue;
      const val = newRowDraft[f.name];
      if (f.type === 'number') row[f.name] = Number(val || 0);
      else if (f.type === 'boolean') row[f.name] = Boolean(val);
      else if (f.type === 'select') row[f.name] = String(val || f.options?.[0] || '');
      else row[f.name] = String(val || '');
    }
    commitProjectUpdate((draft) => {
      const col = draft.collections.find((c) => c.id === activeCol.id);
      if (col) col.seedData.unshift(row);
    });
    setNewRowDraft({});
  };

  const exportSeedCsv = () => {
    if (!activeCol) return;
    const headers = activeCol.fields.map((f) => f.name);
    const lines = [
      headers.join(','),
      ...activeCol.seedData.map((r) => headers.map((h) => JSON.stringify(r[h] ?? '')).join(',')),
    ];
    downloadTextFile(`${activeCol.id}-seed.csv`, lines.join('\n'), 'text/csv');
  };

  return (
    <div className="flex-1 overflow-y-auto bg-slate-950 p-4 sm:p-6 flex flex-col md:flex-row gap-5">
      {/* Collections list */}
      <div className="w-full md:w-64 shrink-0 flex flex-col gap-3">
        <div className="text-sm font-bold text-white flex items-center gap-2">
          <Database size={16} className="text-blue-400" /> Collections
        </div>
        <form onSubmit={handleCreateCollection} className="flex gap-1.5">
          <input
            type="text"
            placeholder="Collection name..."
            value={newColName}
            onChange={(e) => setNewColName(e.target.value)}
            className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-white"
          />
          <button
            type="submit"
            aria-label="Create collection"
            title="Create collection"
            className="px-2.5 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium"
          >
            <Plus size={14} aria-hidden="true" />
          </button>
        </form>

        <div className="flex flex-col gap-1.5">
          {project.collections.map((c) => (
            <div
              key={c.id}
              onClick={() => setActiveColId(c.id)}
              className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs cursor-pointer ${
                activeCol?.id === c.id
                  ? 'bg-blue-600/20 border-blue-500 text-white'
                  : 'bg-slate-900 border-slate-800 text-slate-300'
              }`}
            >
              <div>
                <div className="font-semibold">{c.name}</div>
                <div className="text-[10px] text-slate-400">
                  {c.id} · {c.fields.length} fields · {c.seedData.length} rows
                </div>
              </div>
              <button
                type="button"
                aria-label={`Remove collection ${c.name}`}
                title={`Remove collection ${c.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  dispatchCommands([{ operation: 'REMOVE_COLLECTION', collectionId: c.id }]);
                }}
                className="text-slate-400 hover:text-red-400"
              >
                <Trash2 size={13} aria-hidden="true" />
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Collection details */}
      {!activeCol ? (
        <div className="flex-1 flex items-center justify-center text-sm text-slate-500">
          Create a collection to define fields and sample records.
        </div>
      ) : (
        <div className="flex-1 flex flex-col gap-5 min-w-0">
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Fields for {activeCol.name}</h3>
              <button
                type="button"
                onClick={exportSeedCsv}
                className="inline-flex items-center gap-1 text-xs text-blue-400 hover:underline"
              >
                <Download size={13} /> Export CSV
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {activeCol.fields.map((f) => (
                <div
                  key={f.name}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs flex items-center gap-2"
                >
                  <span className="font-semibold text-slate-200">{f.name}</span>
                  <span className="text-blue-400">{f.type}</span>
                  {f.required && <span className="text-amber-400">*</span>}
                </div>
              ))}
            </div>

            <form onSubmit={handleAddField} className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-800">
              <input
                type="text"
                placeholder="Field name (e.g. amount)"
                value={newFieldName}
                onChange={(e) => setNewFieldName(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-white"
              />
              <select
                value={newFieldType}
                onChange={(e) => setNewFieldType(e.target.value as FieldType)}
                className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-white"
              >
                <option value="string">string</option>
                <option value="number">number</option>
                <option value="boolean">boolean</option>
                <option value="date">date</option>
                <option value="select">select</option>
                <option value="relation">relation</option>
              </select>
              {newFieldType === 'select' ? (
                <input
                  type="text"
                  placeholder="Options comma-separated"
                  value={newFieldOptions}
                  onChange={(e) => setNewFieldOptions(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-white"
                />
              ) : (
                <label className="inline-flex items-center gap-2 text-xs text-slate-300 px-2">
                  <input
                    type="checkbox"
                    checked={newFieldRequired}
                    onChange={(e) => setNewFieldRequired(e.target.checked)}
                  />
                  Required
                </label>
              )}
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-medium text-white"
              >
                Add Field
              </button>
            </form>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col gap-3">
            <h3 className="text-sm font-bold text-white">Seed Records ({activeCol.seedData.length})</h3>
            <form onSubmit={handleAddSeedRow} className="flex flex-wrap gap-2">
              {activeCol.fields
                .filter((f) => f.name !== 'id')
                .map((f) => (
                  <input
                    key={f.name}
                    type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'}
                    placeholder={f.label}
                    value={String(newRowDraft[f.name] ?? '')}
                    onChange={(e) => setNewRowDraft((p) => ({ ...p, [f.name]: e.target.value }))}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-white"
                  />
                ))}
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white"
              >
                + Add Seed Row
              </button>
            </form>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-950 text-slate-400">
                  <tr>
                    {activeCol.fields.map((f) => (
                      <th key={f.name} className="px-3 py-2">
                        {f.label}
                      </th>
                    ))}
                    <th className="px-3 py-2 text-right">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {activeCol.seedData.map((row) => (
                    <tr key={String(row.id)}>
                      {activeCol.fields.map((f) => (
                        <td key={f.name} className="px-3 py-2 text-slate-200">
                          {String(row[f.name] ?? '')}
                        </td>
                      ))}
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            commitProjectUpdate((draft) => {
                              const col = draft.collections.find((c) => c.id === activeCol.id);
                              if (col) {
                                col.seedData = col.seedData.filter(
                                  (r) => String(r.id) !== String(row.id),
                                );
                              }
                            })
                          }
                          className="text-red-400 hover:underline"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
