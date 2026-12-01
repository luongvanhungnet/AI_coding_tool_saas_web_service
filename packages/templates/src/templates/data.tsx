import React, { useRef, useState } from 'react';
import type { DataCollection, FieldDefinition, TemplateDefinition } from '@templateforge/core';
import {
  computeInlineStyle,
  formatCurrency,
  isVisible,
  renderLucideIcon,
  triggerCsvDownload,
  triggerTextDownload,
} from '../runtime/helpers.js';

function resolveCollection(runtime: { project: { collections: DataCollection[] } }, id?: unknown): DataCollection | undefined {
  const s = String(id || '');
  return runtime.project.collections.find((c) => c.id === s) ?? runtime.project.collections[0];
}

function formatCellValue(val: unknown, field: FieldDefinition, runtime: { project: { theme: any } }): string {
  if (val === undefined || val === null) return '—';
  if (field.type === 'boolean') return val ? 'Yes' : 'No';
  if (field.type === 'number' && /amount|price|cost|salary|total|income|balance/i.test(field.name)) {
    return formatCurrency(Number(val), runtime.project.theme);
  }
  return String(val);
}

export const dataTemplates: Array<TemplateDefinition<React.ReactNode>> = [
  {
    manifest: {
      id: 'data.table',
      name: 'Data Table',
      category: 'Data',
      description: 'Sortable, searchable table bound to a collection with delete row support.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react', 'lucide-react'],
      properties: {
        title: { type: 'string', label: 'Title', default: 'Records' },
        collectionId: { type: 'collection', label: 'Collection', default: '' },
        pageSize: { type: 'number', label: 'Rows per page', default: 10, min: 1, max: 100 },
        allowDelete: { type: 'boolean', label: 'Allow Row Delete', default: true },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const col = resolveCollection(runtime, instance.dataBinding?.collectionId || instance.props.collectionId);
      const isDark = runtime.project.theme.mode === 'dark';
      if (!col) {
        return (
          <div className="border border-dashed rounded-xl p-4 text-xs text-slate-400">
            Data Table: Create or bind a data collection in Data Manager.
          </div>
        );
      }

      const allRows = runtime.getRecords(col.id);
      const pageSize = Math.max(1, Number(instance.props.pageSize ?? 10));
      const pageIdx = runtime.getPageIndex(col.id);
      const totalPages = Math.max(1, Math.ceil(allRows.length / pageSize));
      const safePage = Math.min(pageIdx, totalPages);
      const rows = allRows.slice((safePage - 1) * pageSize, safePage * pageSize);
      const visibleFields = col.fields.filter((f) => f.name !== 'id');
      const allowDelete = instance.props.allowDelete !== false;
      const currentSort = runtime.getSort(col.id);

      return (
        <div
          style={computeInlineStyle(instance, {
            backgroundColor: runtime.project.theme.surfaceColor,
            borderRadius: `${runtime.project.theme.borderRadius}px`,
          })}
          className={`border rounded-xl overflow-hidden shadow-sm ${
            isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
          }`}
        >
          <div className="px-4 py-3 flex items-center justify-between border-b border-slate-200/30">
            <div className="font-semibold text-sm">
              {String(instance.props.title || col.name)} ({allRows.length})
            </div>
            {totalPages > 1 && (
              <div className="flex items-center gap-1 text-xs">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => runtime.setPageIndex(col.id, safePage - 1)}
                  className="px-2 py-1 rounded border disabled:opacity-40"
                >
                  Prev
                </button>
                <span>
                  {safePage}/{totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => runtime.setPageIndex(col.id, safePage + 1)}
                  className="px-2 py-1 rounded border disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className={isDark ? 'bg-slate-800/70 text-slate-300' : 'bg-slate-50 text-slate-600'}>
                <tr>
                  {visibleFields.map((f) => (
                    <th key={f.name} className="px-4 py-2.5 font-medium whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() =>
                          runtime.setSort(col.id, {
                            field: f.name,
                            dir: currentSort?.field === f.name && currentSort.dir === 'asc' ? 'desc' : 'asc',
                          })
                        }
                        className="inline-flex items-center gap-1 hover:underline"
                      >
                        <span>{f.label}</span>
                        {currentSort?.field === f.name && (
                          <span>{currentSort.dir === 'asc' ? '↑' : '↓'}</span>
                        )}
                      </button>
                    </th>
                  ))}
                  {allowDelete && <th className="px-4 py-2.5 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/20">
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={visibleFields.length + (allowDelete ? 1 : 0)} className="px-4 py-6 text-center text-xs opacity-60">
                      No matching records found.
                    </td>
                  </tr>
                ) : (
                  rows.map((row) => (
                    <tr key={String(row.id)} className={isDark ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50'}>
                      {visibleFields.map((f) => (
                        <td key={f.name} className="px-4 py-2.5 whitespace-nowrap">
                          {formatCellValue(row[f.name], f, runtime)}
                        </td>
                      ))}
                      {allowDelete && (
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              if (!runtime.isDesignMode) {
                                runtime.deleteRecord(col.id, String(row.id));
                                runtime.showNotification('Record deleted', 'info');
                              }
                            }}
                            className="text-red-500 hover:text-red-700 text-xs font-medium"
                          >
                            Delete
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'data.list',
      name: 'Data List',
      category: 'Data',
      description: 'Mobile-friendly card list displaying collection items.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      properties: {
        title: { type: 'string', label: 'Title', default: 'Items' },
        collectionId: { type: 'collection', label: 'Collection', default: '' },
        titleField: { type: 'string', label: 'Title Field', default: 'title' },
        subtitleField: { type: 'string', label: 'Subtitle Field', default: 'category' },
        valueField: { type: 'string', label: 'Value Field', default: 'amount' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const col = resolveCollection(runtime, instance.dataBinding?.collectionId || instance.props.collectionId);
      const isDark = runtime.project.theme.mode === 'dark';
      if (!col) return <div className="text-xs text-slate-400 p-3 border rounded-lg">Bind a collection to display list.</div>;
      const rows = runtime.getRecords(col.id);
      const tf = String(instance.props.titleField || col.fields[1]?.name || 'id');
      const sf = String(instance.props.subtitleField || '');
      const vf = String(instance.props.valueField || '');

      return (
        <div
          style={computeInlineStyle(instance, {
            backgroundColor: runtime.project.theme.surfaceColor,
            borderRadius: `${runtime.project.theme.borderRadius}px`,
          })}
          className={`border rounded-xl p-4 flex flex-col gap-2 ${
            isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
          }`}
        >
          <div className="font-semibold text-sm">{String(instance.props.title || col.name)}</div>
          {rows.length === 0 && <div className="text-xs opacity-60 py-3">No items yet.</div>}
          <div className="divide-y divide-slate-200/20">
            {rows.slice(0, 12).map((row) => (
              <div key={String(row.id)} className="py-2 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium truncate">{String(row[tf] ?? row.name ?? row.title ?? row.id)}</div>
                  {sf && row[sf] !== undefined && (
                    <div className="text-xs opacity-60 truncate">{String(row[sf])}</div>
                  )}
                </div>
                {vf && row[vf] !== undefined && (
                  <div className="text-sm font-semibold whitespace-nowrap">
                    {typeof row[vf] === 'number' && /amount|price|income|cost/i.test(vf)
                      ? formatCurrency(Number(row[vf]), runtime.project.theme)
                      : String(row[vf])}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'data.crud_form',
      name: 'CRUD Form',
      category: 'Data',
      description: 'Auto-generated validated form creating records in a data collection.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      aliases: ['form.expense'],
      dependencies: ['react'],
      supportedEvents: ['onSubmit'],
      properties: {
        title: { type: 'string', label: 'Form Title', default: 'Add New Record' },
        collectionId: { type: 'collection', label: 'Collection', default: '' },
        submitLabel: { type: 'string', label: 'Submit Button Label', default: 'Save Record' },
      },
    },
    render: ({ instance, runtime }) => {
      const [localValues, setLocalValues] = useState<Record<string, unknown>>({});
      if (!isVisible(instance, runtime)) return null;
      const col = resolveCollection(runtime, instance.dataBinding?.collectionId || instance.props.collectionId);
      const isDark = runtime.project.theme.mode === 'dark';
      if (!col) {
        return <div className="border border-dashed rounded-xl p-4 text-xs text-slate-400">CRUD Form: Select a collection.</div>;
      }

      const fields = col.fields.filter((f) => f.name !== 'id');

      const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (runtime.isDesignMode) return;
        const payload: Record<string, unknown> = {};
        for (const f of fields) {
          let val = localValues[f.name];
          if ((val === undefined || val === '') && f.type === 'select' && f.options?.length) {
            val = f.options[0];
          }
          if ((val === undefined || val === '') && f.type === 'date') {
            val = new Date().toISOString().slice(0, 10);
          }
          if (f.type === 'boolean' && val === undefined) {
            val = false;
          }
          payload[f.name] = val;
        }
        const res = runtime.createRecord(col.id, payload);
        if (!res.ok) {
          runtime.showNotification(res.error || 'Please check form fields.', 'error');
          return;
        }
        setLocalValues({});
        runtime.showNotification(`${col.name} record saved!`, 'success');
        runtime.triggerEvent(instance, 'onSubmit', res.record);
      };

      return (
        <form
          onSubmit={handleSubmit}
          style={computeInlineStyle(instance, {
            backgroundColor: runtime.project.theme.surfaceColor,
            borderRadius: `${runtime.project.theme.borderRadius}px`,
          })}
          className={`border rounded-xl p-4 flex flex-col gap-3 shadow-sm ${
            isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
          }`}
        >
          <h3 className="font-semibold text-sm">{String(instance.props.title || `Add ${col.name}`)}</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {fields.map((f) => (
              <label key={f.name} className="flex flex-col gap-1 text-xs">
                <span className="font-medium opacity-80">
                  {f.label}
                  {f.required ? ' *' : ''}
                </span>
                {f.type === 'select' ? (
                  <select
                    value={String(localValues[f.name] ?? f.options?.[0] ?? '')}
                    onChange={(e) => setLocalValues((prev) => ({ ...prev, [f.name]: e.target.value }))}
                    className={`px-3 py-2 rounded-lg border text-sm ${
                      isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                    }`}
                  >
                    {(f.options || []).map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                ) : f.type === 'boolean' ? (
                  <input
                    type="checkbox"
                    checked={Boolean(localValues[f.name])}
                    onChange={(e) => setLocalValues((prev) => ({ ...prev, [f.name]: e.target.checked }))}
                    className="w-4 h-4 mt-1 accent-blue-600"
                  />
                ) : (
                  <input
                    type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'}
                    step={f.type === 'number' ? 'any' : undefined}
                    required={f.required}
                    value={String(localValues[f.name] ?? (f.type === 'date' ? new Date().toISOString().slice(0, 10) : ''))}
                    onChange={(e) => setLocalValues((prev) => ({ ...prev, [f.name]: e.target.value }))}
                    className={`px-3 py-2 rounded-lg border text-sm ${
                      isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
                    }`}
                  />
                )}
              </label>
            ))}
          </div>
          <button
            type="submit"
            style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#ffffff' }}
            className="px-4 py-2 rounded-lg text-sm font-medium w-fit hover:opacity-90"
          >
            {String(instance.props.submitLabel || 'Save Record')}
          </button>
        </form>
      );
    },
  },
  {
    manifest: {
      id: 'data.search',
      name: 'Collection Search',
      category: 'Data',
      description: 'Live keyword filter controlling collection queries.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react', 'lucide-react'],
      properties: {
        collectionId: { type: 'collection', label: 'Collection', default: '' },
        placeholder: { type: 'string', label: 'Placeholder', default: 'Search...' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const col = resolveCollection(runtime, instance.dataBinding?.collectionId || instance.props.collectionId);
      const isDark = runtime.project.theme.mode === 'dark';
      const query = col ? runtime.getSearchQuery(col.id) : '';
      return (
        <div
          style={computeInlineStyle(instance)}
          className={`flex items-center gap-2 px-3 py-2 rounded-lg border ${
            isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
          }`}
        >
          {renderLucideIcon('Search', 16, 'opacity-60')}
          <input
            type="text"
            value={query}
            placeholder={String(instance.props.placeholder || 'Search...')}
            onChange={(e) => col && runtime.setSearchQuery(col.id, e.target.value)}
            className="w-full bg-transparent text-sm outline-none"
          />
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'data.filter',
      name: 'Collection Filter',
      category: 'Data',
      description: 'Dropdown filter by any select/category field in a collection.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      properties: {
        collectionId: { type: 'collection', label: 'Collection', default: '' },
        field: { type: 'field', label: 'Filter Field', default: 'category' },
        allLabel: { type: 'string', label: 'All Option Label', default: 'All Categories' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const col = resolveCollection(runtime, instance.dataBinding?.collectionId || instance.props.collectionId);
      if (!col) return null;
      const fieldName = String(instance.props.field || 'category');
      const fieldDef = col.fields.find((f) => f.name === fieldName);
      const distinctValues = fieldDef?.options?.length
        ? fieldDef.options
        : Array.from(new Set(col.seedData.map((r) => String(r[fieldName] ?? '')).filter(Boolean)));
      const current = runtime.getFilter(col.id);
      const isDark = runtime.project.theme.mode === 'dark';

      return (
        <select
          style={computeInlineStyle(instance)}
          value={current?.field === fieldName ? current.value : ''}
          onChange={(e) =>
            runtime.setFilter(col.id, e.target.value ? { field: fieldName, value: e.target.value } : null)
          }
          className={`px-3 py-2 rounded-lg border text-sm ${
            isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
          }`}
        >
          <option value="">{String(instance.props.allLabel || 'All')}</option>
          {distinctValues.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      );
    },
  },
  {
    manifest: {
      id: 'data.sort',
      name: 'Collection Sort',
      category: 'Data',
      description: 'Sort selector for ordering records ascending or descending.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      properties: {
        collectionId: { type: 'collection', label: 'Collection', default: '' },
        field: { type: 'field', label: 'Sort Field', default: 'amount' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const col = resolveCollection(runtime, instance.dataBinding?.collectionId || instance.props.collectionId);
      if (!col) return null;
      const current = runtime.getSort(col.id);
      const isDark = runtime.project.theme.mode === 'dark';
      return (
        <div style={computeInlineStyle(instance)} className="inline-flex items-center gap-2">
          <select
            value={current ? `${current.field}:${current.dir}` : ''}
            onChange={(e) => {
              const [field, dir] = e.target.value.split(':');
              runtime.setSort(col.id, field ? { field, dir: (dir as 'asc' | 'desc') || 'asc' } : null);
            }}
            className={`px-3 py-2 rounded-lg border text-sm ${
              isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
            }`}
          >
            <option value="">Default Order</option>
            {col.fields
              .filter((f) => f.name !== 'id')
              .flatMap((f) => [
                <option key={`${f.name}:asc`} value={`${f.name}:asc`}>
                  {f.label} (A-Z / Low-High)
                </option>,
                <option key={`${f.name}:desc`} value={`${f.name}:desc`}>
                  {f.label} (Z-A / High-Low)
                </option>,
              ])}
          </select>
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'data.pagination',
      name: 'Pagination Controls',
      category: 'Data',
      description: 'Page navigation controls for bound data collections.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      properties: {
        collectionId: { type: 'collection', label: 'Collection', default: '' },
        pageSize: { type: 'number', label: 'Page Size', default: 10, min: 1, max: 100 },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const col = resolveCollection(runtime, instance.dataBinding?.collectionId || instance.props.collectionId);
      if (!col) return null;
      const total = runtime.getRecords(col.id).length;
      const pageSize = Math.max(1, Number(instance.props.pageSize ?? 10));
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const current = Math.min(runtime.getPageIndex(col.id), totalPages);
      return (
        <div style={computeInlineStyle(instance)} className="flex items-center justify-between text-xs py-1">
          <span>
            Page {current} of {totalPages} ({total} records)
          </span>
          <div className="flex gap-1.5">
            <button
              type="button"
              disabled={current <= 1}
              onClick={() => runtime.setPageIndex(col.id, current - 1)}
              className="px-2.5 py-1 rounded border disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={current >= totalPages}
              onClick={() => runtime.setPageIndex(col.id, current + 1)}
              className="px-2.5 py-1 rounded border disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'data.local_db',
      name: 'Local Database Status',
      category: 'Data',
      description: 'Displays local-first database storage status and record counts.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react', 'lucide-react'],
      properties: {
        title: { type: 'string', label: 'Title', default: 'Local Database' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const cols = runtime.project.collections;
      const totalRecords = cols.reduce((acc, c) => acc + runtime.getRecords(c.id).length, 0);
      return (
        <div style={computeInlineStyle(instance)} className="border rounded-xl p-3 flex items-center justify-between text-xs border-slate-300/60">
          <div className="flex items-center gap-2">
            {renderLucideIcon('Database', 16)}
            <span className="font-semibold">{String(instance.props.title || 'Local Database')}</span>
          </div>
          <span>
            {cols.length} collection(s) · {totalRecords} record(s) stored locally
          </span>
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'data.collection',
      name: 'Collection Schema Card',
      category: 'Data',
      description: 'Displays schema fields and count for a selected collection.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      properties: {
        collectionId: { type: 'collection', label: 'Collection', default: '' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const col = resolveCollection(runtime, instance.dataBinding?.collectionId || instance.props.collectionId);
      if (!col) return null;
      return (
        <div style={computeInlineStyle(instance)} className="border rounded-xl p-3 text-xs border-slate-300/60 flex flex-col gap-1.5">
          <div className="font-semibold text-sm">{col.name}</div>
          <div className="flex flex-wrap gap-1.5">
            {col.fields.map((f) => (
              <span key={f.name} className="px-2 py-0.5 rounded bg-slate-500/10">
                {f.name}: {f.type}
              </span>
            ))}
          </div>
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'data.csv_import',
      name: 'CSV Import',
      category: 'Data',
      description: 'Upload a CSV file and import validated rows into a collection.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react', 'lucide-react'],
      properties: {
        label: { type: 'string', label: 'Button Label', default: 'Import CSV' },
        collectionId: { type: 'collection', label: 'Target Collection', default: '' },
      },
    },
    render: ({ instance, runtime }) => {
      const inputRef = useRef<HTMLInputElement>(null);
      if (!isVisible(instance, runtime)) return null;
      const col = resolveCollection(runtime, instance.dataBinding?.collectionId || instance.props.collectionId);
      return (
        <div style={computeInlineStyle(instance)} className="inline-flex">
          <input
            ref={inputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file || !col) return;
              const text = await file.text();
              const res = runtime.importCsv(col.id, text);
              runtime.showNotification(
                `Imported ${res.imported} record(s)${res.errors.length ? ` (${res.errors.length} skipped)` : ''}`,
                res.imported > 0 ? 'success' : 'warning',
              );
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => !runtime.isDesignMode && inputRef.current?.click()}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-sm font-medium hover:bg-slate-500/10"
          >
            {renderLucideIcon('Upload', 15)}
            <span>{String(instance.props.label || 'Import CSV')}</span>
          </button>
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'data.csv_export',
      name: 'CSV Export',
      category: 'Data',
      description: 'Download collection records as an Excel-safe CSV spreadsheet.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react', 'lucide-react'],
      properties: {
        label: { type: 'string', label: 'Button Label', default: 'Export CSV' },
        collectionId: { type: 'collection', label: 'Collection', default: '' },
        filename: { type: 'string', label: 'Filename', default: 'export.csv' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const col = resolveCollection(runtime, instance.dataBinding?.collectionId || instance.props.collectionId);
      return (
        <button
          type="button"
          style={computeInlineStyle(instance, { borderColor: runtime.project.theme.primaryColor })}
          onClick={() => {
            if (runtime.isDesignMode || !col) return;
            const csv = runtime.exportCsv(col.id);
            triggerCsvDownload(String(instance.props.filename || `${col.id}.csv`), csv);
            runtime.showNotification(`Downloaded ${col.id} CSV`, 'success');
          }}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-sm font-medium hover:bg-slate-500/10 w-fit"
        >
          {renderLucideIcon('Download', 15)}
          <span>{String(instance.props.label || 'Export CSV')}</span>
        </button>
      );
    },
  },
  {
    manifest: {
      id: 'data.backup',
      name: 'Data Backup',
      category: 'Data',
      description: 'Export a complete JSON backup of all local app collections.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react', 'lucide-react'],
      properties: {
        label: { type: 'string', label: 'Button Label', default: 'Download Backup JSON' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      return (
        <button
          type="button"
          style={computeInlineStyle(instance)}
          onClick={() => {
            if (runtime.isDesignMode) return;
            const json = runtime.exportBackup();
            triggerTextDownload(`${runtime.project.id}-backup.json`, json);
            runtime.showNotification('Full data backup downloaded.', 'success');
          }}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-sm font-medium hover:bg-slate-500/10 w-fit"
        >
          {renderLucideIcon('HardDriveDownload', 15)}
          <span>{String(instance.props.label || 'Download Backup JSON')}</span>
        </button>
      );
    },
  },
  {
    manifest: {
      id: 'data.restore',
      name: 'Data Restore',
      category: 'Data',
      description: 'Restore collection records from a previously downloaded JSON backup.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react', 'lucide-react'],
      properties: {
        label: { type: 'string', label: 'Button Label', default: 'Restore Backup JSON' },
      },
    },
    render: ({ instance, runtime }) => {
      const inputRef = useRef<HTMLInputElement>(null);
      if (!isVisible(instance, runtime)) return null;
      return (
        <div style={computeInlineStyle(instance)} className="inline-flex">
          <input
            ref={inputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const text = await file.text();
              const res = runtime.restoreBackup(text);
              runtime.showNotification(
                res.ok ? 'Backup restored successfully!' : res.error || 'Failed to restore backup.',
                res.ok ? 'success' : 'error',
              );
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => !runtime.isDesignMode && inputRef.current?.click()}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-sm font-medium hover:bg-slate-500/10"
          >
            {renderLucideIcon('RotateCcw', 15)}
            <span>{String(instance.props.label || 'Restore Backup JSON')}</span>
          </button>
        </div>
      );
    },
  },
];
