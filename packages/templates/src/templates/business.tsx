import React, { useState } from 'react';
import type { TemplateDefinition } from '@templateforge/core';
import {
  computeInlineStyle,
  formatCurrency,
  formatDisplayValue,
  isVisible,
  renderLucideIcon,
} from '../runtime/helpers.js';

export const businessTemplates: Array<TemplateDefinition<React.ReactNode>> = [
  {
    manifest: {
      id: 'business.dashboard',
      name: 'Business Dashboard',
      category: 'Business',
      description: 'Executive summary strip aggregating collections across the workspace.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      isContainer: true,
      dependencies: ['react', 'lucide-react'],
      properties: {
        title: { type: 'string', label: 'Dashboard Title', default: 'Business Overview' },
        subtitle: { type: 'string', label: 'Subtitle', default: 'Real-time local metrics' },
      },
    },
    render: ({ instance, runtime, children }) => {
      if (!isVisible(instance, runtime)) return null;
      const isDark = runtime.project.theme.mode === 'dark';
      return (
        <section style={computeInlineStyle(instance)} className="flex flex-col gap-4 w-full">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h2 className="text-xl font-bold">{String(instance.props.title || 'Overview')}</h2>
              <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
                {String(instance.props.subtitle || '')}
              </p>
            </div>
            <div className="text-xs px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-600 font-medium">
              {runtime.project.collections.length} Collection(s) Active
            </div>
          </div>
          {children}
        </section>
      );
    },
  },
  {
    manifest: {
      id: 'business.summary_card',
      name: 'Summary KPI Card',
      category: 'Business',
      description: 'KPI card displaying sum, average, count, min, or max of a collection field.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      aliases: ['dashboard.summary'],
      dependencies: ['react', 'lucide-react'],
      properties: {
        title: { type: 'string', label: 'KPI Title', default: 'Total Expenses' },
        collectionId: { type: 'collection', label: 'Collection', default: '' },
        field: { type: 'field', label: 'Field', default: 'amount' },
        aggregation: { type: 'select', label: 'Aggregation', default: 'sum', options: ['sum', 'avg', 'count', 'min', 'max'] },
        format: { type: 'select', label: 'Display Format', default: 'currency', options: ['currency', 'integer', 'number', 'percent'] },
        icon: { type: 'icon', label: 'Icon', default: 'DollarSign' },
        accentColor: { type: 'color', label: 'Accent Color', default: '#2563EB' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const colId = String(
        instance.dataBinding?.collectionId ||
          instance.props.collectionId ||
          runtime.project.collections[0]?.id ||
          '',
      );
      const field = String(instance.dataBinding?.field || instance.props.field || 'amount');
      const agg = (instance.dataBinding?.aggregation || instance.props.aggregation || 'sum') as
        | 'sum'
        | 'avg'
        | 'count'
        | 'min'
        | 'max';
      const val = colId ? runtime.aggregate(colId, field, agg) : 0;
      const isDark = runtime.project.theme.mode === 'dark';
      const accent = String(instance.props.accentColor || runtime.project.theme.primaryColor);
      return (
        <div
          style={computeInlineStyle(instance, {
            backgroundColor: runtime.project.theme.surfaceColor,
            borderRadius: `${runtime.project.theme.borderRadius}px`,
          })}
          className={`border rounded-xl p-4 shadow-sm flex items-center justify-between gap-3 ${
            isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
          }`}
        >
          <div>
            <div className={`text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              {String(instance.props.title || 'Summary')}
            </div>
            <div className="text-2xl font-bold mt-1">
              {formatDisplayValue(val, instance.props.format, runtime.project.theme)}
            </div>
          </div>
          <div
            className="w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0"
            style={{ backgroundColor: accent }}
          >
            {renderLucideIcon(instance.props.icon || 'DollarSign', 20)}
          </div>
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'business.expense_tracker',
      name: 'Expense Tracker Widget',
      category: 'Business',
      description: 'Quick-entry expense form + live expense total + recent entries.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react', 'lucide-react'],
      properties: {
        title: { type: 'string', label: 'Title', default: 'Quick Expense Tracker' },
        collectionId: { type: 'collection', label: 'Expenses Collection', default: 'expenses' },
      },
    },
    render: ({ instance, runtime }) => {
      const [title, setTitle] = useState('');
      const [amount, setAmount] = useState('');
      const [category, setCategory] = useState('Food');
      if (!isVisible(instance, runtime)) return null;
      const colId = String(instance.dataBinding?.collectionId || instance.props.collectionId || 'expenses');
      const rows = runtime.getRecords(colId);
      const total = runtime.aggregate(colId, 'amount', 'sum');
      const isDark = runtime.project.theme.mode === 'dark';

      const handleAdd = (e: React.FormEvent) => {
        e.preventDefault();
        if (runtime.isDesignMode) return;
        const res = runtime.createRecord(colId, {
          title: title.trim(),
          amount: Number(amount),
          category,
          date: new Date().toISOString().slice(0, 10),
        });
        if (!res.ok) {
          runtime.showNotification(res.error || 'Invalid expense input.', 'error');
          return;
        }
        setTitle('');
        setAmount('');
        runtime.showNotification('Expense added!', 'success');
      };

      return (
        <div
          style={computeInlineStyle(instance, {
            backgroundColor: runtime.project.theme.surfaceColor,
            borderRadius: `${runtime.project.theme.borderRadius}px`,
          })}
          className={`border rounded-xl p-4 shadow-sm flex flex-col gap-3 ${
            isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold text-sm">{String(instance.props.title || 'Expenses')}</span>
            <span className="text-sm font-bold" style={{ color: runtime.project.theme.primaryColor }}>
              {formatCurrency(total, runtime.project.theme)}
            </span>
          </div>
          <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <input
              type="text"
              placeholder="Expense title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border text-sm bg-transparent"
            />
            <input
              type="number"
              step="any"
              placeholder="Amount"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border text-sm bg-transparent"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className={`px-2.5 py-1.5 rounded-lg border text-sm ${isDark ? 'bg-slate-800' : 'bg-white'}`}
            >
              {['Food', 'Transport', 'Utilities', 'Office', 'Other'].map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <button
              type="submit"
              style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }}
              className="px-3 py-1.5 rounded-lg text-sm font-medium"
            >
              Add Expense
            </button>
          </form>
          <div className="divide-y divide-slate-200/20 text-xs">
            {rows.slice(0, 5).map((r) => (
              <div key={String(r.id)} className="py-1.5 flex items-center justify-between">
                <span>
                  {String(r.title)} <span className="opacity-60">({String(r.category)})</span>
                </span>
                <span className="font-semibold">{formatCurrency(Number(r.amount || 0), runtime.project.theme)}</span>
              </div>
            ))}
          </div>
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'business.income_tracker',
      name: 'Income Tracker Widget',
      category: 'Business',
      description: 'Quick-entry income tracker computing total inflows.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      properties: {
        title: { type: 'string', label: 'Title', default: 'Income Tracker' },
        collectionId: { type: 'collection', label: 'Income Collection', default: 'incomes' },
      },
    },
    render: ({ instance, runtime }) => {
      const [source, setSource] = useState('');
      const [amount, setAmount] = useState('');
      if (!isVisible(instance, runtime)) return null;
      const colId = String(instance.dataBinding?.collectionId || instance.props.collectionId || 'incomes');
      const total = runtime.aggregate(colId, 'amount', 'sum');
      const rows = runtime.getRecords(colId);
      const isDark = runtime.project.theme.mode === 'dark';

      const handleAdd = (e: React.FormEvent) => {
        e.preventDefault();
        if (runtime.isDesignMode) return;
        const res = runtime.createRecord(colId, {
          title: source.trim(),
          amount: Number(amount),
          category: 'Revenue',
          date: new Date().toISOString().slice(0, 10),
        });
        if (!res.ok) {
          runtime.showNotification(res.error || 'Invalid income record.', 'error');
          return;
        }
        setSource('');
        setAmount('');
        runtime.showNotification('Income recorded!', 'success');
      };

      return (
        <div
          style={computeInlineStyle(instance, {
            backgroundColor: runtime.project.theme.surfaceColor,
            borderRadius: `${runtime.project.theme.borderRadius}px`,
          })}
          className={`border rounded-xl p-4 shadow-sm flex flex-col gap-3 ${
            isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold text-sm">{String(instance.props.title || 'Income')}</span>
            <span className="text-sm font-bold text-emerald-600">{formatCurrency(total, runtime.project.theme)}</span>
          </div>
          <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="text"
              placeholder="Income source"
              value={source}
              onChange={(e) => setSource(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border text-sm bg-transparent"
            />
            <input
              type="number"
              step="any"
              placeholder="Amount"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border text-sm bg-transparent"
            />
            <button type="submit" className="px-3 py-1.5 rounded-lg text-sm font-medium bg-emerald-600 text-white">
              Add Income
            </button>
          </form>
          <div className="divide-y divide-slate-200/20 text-xs">
            {rows.slice(0, 5).map((r) => (
              <div key={String(r.id)} className="py-1.5 flex items-center justify-between">
                <span>{String(r.title || r.source)}</span>
                <span className="font-semibold text-emerald-600">
                  +{formatCurrency(Number(r.amount || 0), runtime.project.theme)}
                </span>
              </div>
            ))}
          </div>
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'business.inventory_list',
      name: 'Inventory Stock List',
      category: 'Business',
      description: 'Stock list with live quantity +/- adjustment and low-stock alert badge.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      properties: {
        title: { type: 'string', label: 'Title', default: 'Inventory Stock' },
        collectionId: { type: 'collection', label: 'Inventory Collection', default: 'products' },
        lowStockThreshold: { type: 'number', label: 'Low Stock Threshold', default: 5, min: 0 },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const colId = String(instance.dataBinding?.collectionId || instance.props.collectionId || 'products');
      const threshold = Number(instance.props.lowStockThreshold ?? 5);
      const rows = runtime.getRecords(colId);
      const isDark = runtime.project.theme.mode === 'dark';

      return (
        <div
          style={computeInlineStyle(instance, {
            backgroundColor: runtime.project.theme.surfaceColor,
            borderRadius: `${runtime.project.theme.borderRadius}px`,
          })}
          className={`border rounded-xl p-4 shadow-sm flex flex-col gap-3 ${
            isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
          }`}
        >
          <div className="font-semibold text-sm">{String(instance.props.title || 'Inventory Stock')}</div>
          <div className="divide-y divide-slate-200/20">
            {rows.map((item) => {
              const qty = Number(item.quantity ?? item.stock ?? 0);
              const low = qty <= threshold;
              return (
                <div key={String(item.id)} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-medium">{String(item.name || item.title || item.sku)}</div>
                    <div className="text-xs opacity-65">
                      SKU: {String(item.sku || 'N/A')} · {formatCurrency(Number(item.price || 0), runtime.project.theme)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {low && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800">
                        Low Stock
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        !runtime.isDesignMode &&
                        runtime.updateRecord(colId, String(item.id), { quantity: Math.max(0, qty - 1) })
                      }
                      className="w-7 h-7 rounded border text-sm font-bold"
                    >
                      -
                    </button>
                    <span className="w-8 text-center text-sm font-semibold">{qty}</span>
                    <button
                      type="button"
                      onClick={() =>
                        !runtime.isDesignMode &&
                        runtime.updateRecord(colId, String(item.id), { quantity: qty + 1 })
                      }
                      className="w-7 h-7 rounded border text-sm font-bold"
                    >
                      +
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'business.product_info',
      name: 'Product Info Cards',
      category: 'Business',
      description: 'Grid of product cards showing SKU, price, category, and stock.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      properties: {
        collectionId: { type: 'collection', label: 'Collection', default: 'products' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const colId = String(instance.dataBinding?.collectionId || instance.props.collectionId || 'products');
      const rows = runtime.getRecords(colId);
      const isDark = runtime.project.theme.mode === 'dark';
      return (
        <div style={computeInlineStyle(instance)} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {rows.slice(0, 6).map((p) => (
            <div
              key={String(p.id)}
              style={{ backgroundColor: runtime.project.theme.surfaceColor }}
              className={`border rounded-xl p-3.5 shadow-sm ${
                isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
              }`}
            >
              <div className="text-xs opacity-60">{String(p.category || 'Product')}</div>
              <div className="font-semibold text-sm mt-0.5">{String(p.name || p.title)}</div>
              <div className="flex items-center justify-between mt-3 text-xs">
                <span className="font-bold text-sm" style={{ color: runtime.project.theme.primaryColor }}>
                  {formatCurrency(Number(p.price || 0), runtime.project.theme)}
                </span>
                <span>Qty: {String(p.quantity ?? 0)}</span>
              </div>
            </div>
          ))}
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'business.customer_info',
      name: 'Customer Directory Cards',
      category: 'Business',
      description: 'Customer contact cards displaying name, email, phone, and status.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      properties: {
        collectionId: { type: 'collection', label: 'Customers Collection', default: 'customers' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const colId = String(instance.dataBinding?.collectionId || instance.props.collectionId || 'customers');
      const rows = runtime.getRecords(colId);
      const isDark = runtime.project.theme.mode === 'dark';
      return (
        <div style={computeInlineStyle(instance)} className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {rows.map((c) => (
            <div
              key={String(c.id)}
              style={{ backgroundColor: runtime.project.theme.surfaceColor }}
              className={`border rounded-xl p-3.5 shadow-sm flex items-start justify-between gap-2 ${
                isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
              }`}
            >
              <div>
                <div className="font-semibold text-sm">{String(c.name || 'Customer')}</div>
                <div className="text-xs opacity-70">{String(c.email || '')}</div>
                <div className="text-xs opacity-70">{String(c.phone || '')}</div>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-blue-100 text-blue-800">
                {String(c.status || 'Active')}
              </span>
            </div>
          ))}
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'business.task_tracker',
      name: 'Task Tracker',
      category: 'Business',
      description: 'Interactive task checklist with status toggling, priority badges, and deletion.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      properties: {
        title: { type: 'string', label: 'Title', default: 'Tasks' },
        collectionId: { type: 'collection', label: 'Tasks Collection', default: 'tasks' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const colId = String(instance.dataBinding?.collectionId || instance.props.collectionId || 'tasks');
      const rows = runtime.getRecords(colId);
      const isDark = runtime.project.theme.mode === 'dark';
      const doneCount = rows.filter((r) => Boolean(r.completed)).length;

      return (
        <div
          style={computeInlineStyle(instance, {
            backgroundColor: runtime.project.theme.surfaceColor,
            borderRadius: `${runtime.project.theme.borderRadius}px`,
          })}
          className={`border rounded-xl p-4 shadow-sm flex flex-col gap-3 ${
            isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold text-sm">{String(instance.props.title || 'Tasks')}</span>
            <span className="text-xs opacity-70">
              {doneCount}/{rows.length} completed
            </span>
          </div>
          <div className="divide-y divide-slate-200/20">
            {rows.map((t) => {
              const completed = Boolean(t.completed);
              return (
                <div key={String(t.id)} className="py-2.5 flex items-center justify-between gap-3">
                  <label className="flex items-center gap-2.5 cursor-pointer flex-1 min-w-0">
                    <input
                      type="checkbox"
                      checked={completed}
                      onChange={(e) =>
                        !runtime.isDesignMode &&
                        runtime.updateRecord(colId, String(t.id), { completed: e.target.checked })
                      }
                      className="w-4 h-4 accent-blue-600"
                    />
                    <span className={`text-sm truncate ${completed ? 'line-through opacity-50' : ''}`}>
                      {String(t.title || t.name)}
                    </span>
                  </label>
                  <div className="flex items-center gap-2 shrink-0">
                    {t.priority != null && (
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-500/15 font-medium">
                        {String(t.priority)}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => !runtime.isDesignMode && runtime.deleteRecord(colId, String(t.id))}
                      className="text-xs text-red-500 hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'business.category_manager',
      name: 'Category Manager',
      category: 'Business',
      description: 'Manage reusable categories stored in a categories collection.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      properties: {
        title: { type: 'string', label: 'Title', default: 'Categories' },
        collectionId: { type: 'collection', label: 'Categories Collection', default: 'categories' },
      },
    },
    render: ({ instance, runtime }) => {
      const [name, setName] = useState('');
      if (!isVisible(instance, runtime)) return null;
      const colId = String(instance.dataBinding?.collectionId || instance.props.collectionId || 'categories');
      const rows = runtime.getRecords(colId);
      const isDark = runtime.project.theme.mode === 'dark';

      const handleAdd = (e: React.FormEvent) => {
        e.preventDefault();
        if (runtime.isDesignMode || !name.trim()) return;
        const res = runtime.createRecord(colId, { name: name.trim() });
        if (res.ok) {
          setName('');
          runtime.showNotification('Category added', 'success');
        }
      };

      return (
        <div
          style={computeInlineStyle(instance, {
            backgroundColor: runtime.project.theme.surfaceColor,
            borderRadius: `${runtime.project.theme.borderRadius}px`,
          })}
          className={`border rounded-xl p-4 shadow-sm flex flex-col gap-3 ${
            isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
          }`}
        >
          <div className="font-semibold text-sm">{String(instance.props.title || 'Categories')}</div>
          <form onSubmit={handleAdd} className="flex gap-2">
            <input
              type="text"
              placeholder="New category..."
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="flex-1 px-3 py-1.5 rounded-lg border text-sm bg-transparent"
            />
            <button
              type="submit"
              style={{ backgroundColor: runtime.project.theme.primaryColor, color: '#fff' }}
              className="px-3 py-1.5 rounded-lg text-sm font-medium"
            >
              Add
            </button>
          </form>
          <div className="flex flex-wrap gap-2">
            {rows.map((r) => (
              <span
                key={String(r.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-slate-500/15"
              >
                {String(r.name || r.title)}
                <button
                  type="button"
                  onClick={() => !runtime.isDesignMode && runtime.deleteRecord(colId, String(r.id))}
                  className="opacity-60 hover:opacity-100"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'business.transaction_history',
      name: 'Transaction History',
      category: 'Business',
      description: 'Chronological ledger showing positive inflows and negative expenses.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      properties: {
        title: { type: 'string', label: 'Title', default: 'Recent Transactions' },
        collectionId: { type: 'collection', label: 'Transactions Collection', default: 'transactions' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const colId = String(
        instance.dataBinding?.collectionId ||
          instance.props.collectionId ||
          runtime.project.collections[0]?.id ||
          'transactions',
      );
      const rows = runtime.getRecords(colId);
      const isDark = runtime.project.theme.mode === 'dark';

      return (
        <div
          style={computeInlineStyle(instance, {
            backgroundColor: runtime.project.theme.surfaceColor,
            borderRadius: `${runtime.project.theme.borderRadius}px`,
          })}
          className={`border rounded-xl p-4 shadow-sm flex flex-col gap-2 ${
            isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
          }`}
        >
          <div className="font-semibold text-sm">{String(instance.props.title || 'Transactions')}</div>
          <div className="divide-y divide-slate-200/20">
            {rows.slice(0, 10).map((r) => {
              const isIncome = String(r.type || '').toLowerCase() === 'income';
              return (
                <div key={String(r.id)} className="py-2 flex items-center justify-between gap-3 text-sm">
                  <div>
                    <div className="font-medium">{String(r.title || r.description || 'Transaction')}</div>
                    <div className="text-xs opacity-60">
                      {String(r.category || '')} · {String(r.date || r.createdAt || '')}
                    </div>
                  </div>
                  <div className={`font-semibold ${isIncome ? 'text-emerald-600' : 'text-rose-600'}`}>
                    {isIncome ? '+' : '-'}
                    {formatCurrency(Math.abs(Number(r.amount || 0)), runtime.project.theme)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      );
    },
  },
];
