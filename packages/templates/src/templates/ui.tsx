import React, { useState } from 'react';
import { isSafeUrl, type TemplateDefinition } from '@templateforge/core';
import { computeInlineStyle, isVisible, renderLucideIcon } from '../runtime/helpers.js';

export const uiTemplates: Array<TemplateDefinition<React.ReactNode>> = [
  {
    manifest: {
      id: 'ui.text',
      name: 'Text',
      category: 'UI',
      description: 'Formatted paragraph text, optionally bound to a variable.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      properties: {
        content: { type: 'textarea', label: 'Text', default: 'Sample text content' },
        variableKey: { type: 'string', label: 'Variable Key (optional)', default: '' },
        muted: { type: 'boolean', label: 'Muted Style', default: false },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const varKey = String(instance.props.variableKey || '');
      const varVal = varKey ? runtime.getVariable(varKey) : undefined;
      const text = varVal !== undefined && varVal !== null ? String(varVal) : String(instance.props.content || '');
      const muted = Boolean(instance.props.muted);
      const isDark = runtime.project.theme.mode === 'dark';
      return (
        <p
          style={computeInlineStyle(instance)}
          className={`text-sm leading-relaxed ${muted ? (isDark ? 'text-slate-400' : 'text-slate-500') : ''}`}
        >
          {text}
        </p>
      );
    },
  },
  {
    manifest: {
      id: 'ui.heading',
      name: 'Heading',
      category: 'UI',
      description: 'Section heading (H1–H3) with optional subtitle.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      properties: {
        text: { type: 'string', label: 'Heading Text', default: 'Dashboard Overview' },
        level: { type: 'select', label: 'Level', default: 'h2', options: ['h1', 'h2', 'h3'] },
        subtitle: { type: 'string', label: 'Subtitle', default: '' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const text = String(instance.props.text || 'Heading');
      const level = String(instance.props.level || 'h2');
      const subtitle = String(instance.props.subtitle || '');
      const isDark = runtime.project.theme.mode === 'dark';
      const cls =
        level === 'h1'
          ? 'text-2xl font-bold tracking-tight'
          : level === 'h3'
            ? 'text-base font-semibold'
            : 'text-xl font-bold tracking-tight';
      return (
        <div style={computeInlineStyle(instance)} className="flex flex-col gap-0.5">
          {level === 'h1' ? (
            <h1 className={cls}>{text}</h1>
          ) : level === 'h3' ? (
            <h3 className={cls}>{text}</h3>
          ) : (
            <h2 className={cls}>{text}</h2>
          )}
          {subtitle && (
            <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>{subtitle}</p>
          )}
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'ui.image',
      name: 'Image',
      category: 'UI',
      description: 'Safe image display using project assets or HTTPS URLs.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      properties: {
        src: { type: 'string', label: 'Image URL / Asset ID', default: '' },
        alt: { type: 'string', label: 'Alt Text', default: 'Application image' },
        height: { type: 'number', label: 'Height (px)', default: 160, min: 40, max: 600 },
        fit: { type: 'select', label: 'Object Fit', default: 'cover', options: ['cover', 'contain'] },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const rawSrc = String(instance.props.src || '');
      const asset = runtime.project.assets.find((a) => a.id === rawSrc || a.name === rawSrc);
      const resolvedSrc = asset ? asset.dataUrl : rawSrc;
      const h = Number(instance.props.height ?? 160);
      const fit = instance.props.fit === 'contain' ? 'object-contain' : 'object-cover';

      if (!resolvedSrc || !isSafeUrl(resolvedSrc)) {
        return (
          <div
            style={computeInlineStyle(instance, { height: `${h}px` })}
            className="w-full rounded-lg border border-dashed border-slate-400/50 flex items-center justify-center text-xs text-slate-400"
          >
            Image Placeholder
          </div>
        );
      }
      return (
        <img
          src={resolvedSrc}
          alt={String(instance.props.alt || '')}
          style={computeInlineStyle(instance, { height: `${h}px` })}
          className={`w-full rounded-lg ${fit}`}
        />
      );
    },
  },
  {
    manifest: {
      id: 'ui.icon',
      name: 'Icon',
      category: 'UI',
      description: 'Crisp vector icon from Lucide icon library.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react', 'lucide-react'],
      properties: {
        name: { type: 'icon', label: 'Icon Name', default: 'Wallet' },
        size: { type: 'number', label: 'Size (px)', default: 24, min: 12, max: 96 },
        color: { type: 'color', label: 'Color', default: '#2563EB' },
        label: { type: 'string', label: 'Optional Label', default: '' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const color = String(instance.props.color || runtime.project.theme.primaryColor);
      const size = Number(instance.props.size ?? 24);
      const label = String(instance.props.label || '');
      return (
        <div style={computeInlineStyle(instance, { color })} className="inline-flex items-center gap-2">
          {renderLucideIcon(instance.props.name, size)}
          {label && <span className="text-sm font-medium">{label}</span>}
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'ui.button',
      name: 'Button',
      category: 'UI',
      description: 'Interactive button executing configured event actions or navigation.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      supportedEvents: ['onClick'],
      properties: {
        label: { type: 'string', label: 'Label', default: 'Click me' },
        variant: { type: 'select', label: 'Variant', default: 'primary', options: ['primary', 'secondary', 'outline', 'danger'] },
        color: { type: 'color', label: 'Color', default: '#2563EB' },
        navigateTo: { type: 'page', label: 'Navigate To Page (optional)', default: '' },
        fullWidth: { type: 'boolean', label: 'Full Width', default: false },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const label = String(instance.props.label || 'Click me');
      const variant = String(instance.props.variant || 'primary');
      const color = String(instance.props.color || runtime.project.theme.primaryColor);
      const navigateTo = String(instance.props.navigateTo || '');
      const fullWidth = Boolean(instance.props.fullWidth);

      const handleClick = () => {
        if (runtime.isDesignMode) return;
        if (instance.events.length > 0) {
          runtime.triggerEvent(instance, 'onClick');
        } else if (navigateTo) {
          runtime.navigate(navigateTo);
        } else {
          runtime.showNotification(`${label} clicked`, 'info');
        }
      };

      const style: React.CSSProperties | undefined =
        variant === 'primary'
          ? { backgroundColor: color, color: '#ffffff' }
          : variant === 'outline'
            ? { borderColor: color, color }
            : variant === 'danger'
              ? { backgroundColor: '#DC2626', color: '#ffffff' }
              : undefined;

      return (
        <button
          type="button"
          onClick={handleClick}
          style={computeInlineStyle(instance, style)}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition shadow-sm hover:opacity-90 active:scale-[0.99] ${
            variant === 'outline'
              ? 'border bg-transparent'
              : variant === 'secondary'
                ? 'bg-slate-200 text-slate-900 dark:bg-slate-700'
                : ''
          } ${fullWidth ? 'w-full' : 'w-fit'}`}
        >
          {label}
        </button>
      );
    },
  },
  {
    manifest: {
      id: 'ui.text_input',
      name: 'Text Input',
      category: 'UI',
      description: 'Single-line text field bound to a form or app variable.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      supportedEvents: ['onChange'],
      properties: {
        label: { type: 'string', label: 'Label', default: 'Title' },
        placeholder: { type: 'string', label: 'Placeholder', default: 'Enter text...' },
        variableKey: { type: 'string', label: 'Variable / Field Key', default: 'textValue' },
        required: { type: 'boolean', label: 'Required', default: false },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const key = String(instance.props.variableKey || instance.id);
      const val = String(runtime.getVariable(key) ?? '');
      const isDark = runtime.project.theme.mode === 'dark';
      return (
        <label style={computeInlineStyle(instance)} className="flex flex-col gap-1 text-sm w-full">
          <span className="font-medium text-xs opacity-80">{String(instance.props.label || 'Input')}</span>
          <input
            type="text"
            value={val}
            placeholder={String(instance.props.placeholder || '')}
            required={Boolean(instance.props.required)}
            onChange={(e) => {
              runtime.setVariable(key, e.target.value);
              runtime.triggerEvent(instance, 'onChange', { value: e.target.value });
            }}
            className={`px-3 py-2 rounded-lg border text-sm outline-none focus:ring-2 focus:ring-blue-500/40 ${
              isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
            }`}
          />
        </label>
      );
    },
  },
  {
    manifest: {
      id: 'ui.number_input',
      name: 'Number Input',
      category: 'UI',
      description: 'Numeric input field with optional min/max bounds.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      supportedEvents: ['onChange'],
      properties: {
        label: { type: 'string', label: 'Label', default: 'Amount' },
        placeholder: { type: 'string', label: 'Placeholder', default: '0.00' },
        variableKey: { type: 'string', label: 'Variable / Field Key', default: 'amountValue' },
        min: { type: 'number', label: 'Min', default: 0 },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const key = String(instance.props.variableKey || instance.id);
      const val = runtime.getVariable(key);
      const isDark = runtime.project.theme.mode === 'dark';
      return (
        <label style={computeInlineStyle(instance)} className="flex flex-col gap-1 text-sm w-full">
          <span className="font-medium text-xs opacity-80">{String(instance.props.label || 'Number')}</span>
          <input
            type="number"
            min={Number(instance.props.min ?? 0)}
            value={val === undefined || val === null ? '' : String(val)}
            placeholder={String(instance.props.placeholder || '0')}
            onChange={(e) => {
              const num = e.target.value === '' ? '' : Number(e.target.value);
              runtime.setVariable(key, num);
              runtime.triggerEvent(instance, 'onChange', { value: num });
            }}
            className={`px-3 py-2 rounded-lg border text-sm outline-none focus:ring-2 focus:ring-blue-500/40 ${
              isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
            }`}
          />
        </label>
      );
    },
  },
  {
    manifest: {
      id: 'ui.date_picker',
      name: 'Date Picker',
      category: 'UI',
      description: 'Calendar date input bound to a variable.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      properties: {
        label: { type: 'string', label: 'Label', default: 'Date' },
        variableKey: { type: 'string', label: 'Variable Key', default: 'selectedDate' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const key = String(instance.props.variableKey || instance.id);
      const val = String(runtime.getVariable(key) || new Date().toISOString().slice(0, 10));
      const isDark = runtime.project.theme.mode === 'dark';
      return (
        <label style={computeInlineStyle(instance)} className="flex flex-col gap-1 text-sm w-full">
          <span className="font-medium text-xs opacity-80">{String(instance.props.label || 'Date')}</span>
          <input
            type="date"
            value={val}
            onChange={(e) => runtime.setVariable(key, e.target.value)}
            className={`px-3 py-2 rounded-lg border text-sm ${
              isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
            }`}
          />
        </label>
      );
    },
  },
  {
    manifest: {
      id: 'ui.dropdown',
      name: 'Dropdown Select',
      category: 'UI',
      description: 'Select menu with configurable options.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      properties: {
        label: { type: 'string', label: 'Label', default: 'Category' },
        optionsCsv: { type: 'string', label: 'Options (comma-separated)', default: 'Food,Transport,Utilities,Other' },
        variableKey: { type: 'string', label: 'Variable Key', default: 'selectedOption' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const opts = String(instance.props.optionsCsv || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const key = String(instance.props.variableKey || instance.id);
      const val = String(runtime.getVariable(key) ?? opts[0] ?? '');
      const isDark = runtime.project.theme.mode === 'dark';
      return (
        <label style={computeInlineStyle(instance)} className="flex flex-col gap-1 text-sm w-full">
          <span className="font-medium text-xs opacity-80">{String(instance.props.label || 'Select')}</span>
          <select
            value={val}
            onChange={(e) => runtime.setVariable(key, e.target.value)}
            className={`px-3 py-2 rounded-lg border text-sm ${
              isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
            }`}
          >
            {opts.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </label>
      );
    },
  },
  {
    manifest: {
      id: 'ui.checkbox',
      name: 'Checkbox',
      category: 'UI',
      description: 'Boolean toggle checkbox bound to a variable.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      properties: {
        label: { type: 'string', label: 'Label', default: 'Mark as completed' },
        variableKey: { type: 'string', label: 'Variable Key', default: 'checkedValue' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const key = String(instance.props.variableKey || instance.id);
      const checked = Boolean(runtime.getVariable(key));
      return (
        <label style={computeInlineStyle(instance)} className="inline-flex items-center gap-2 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={checked}
            onChange={(e) => {
              runtime.setVariable(key, e.target.checked);
              runtime.triggerEvent(instance, 'onToggle', { checked: e.target.checked });
            }}
            className="w-4 h-4 rounded accent-blue-600"
          />
          <span>{String(instance.props.label || 'Check')}</span>
        </label>
      );
    },
  },
  {
    manifest: {
      id: 'ui.search_bar',
      name: 'Search Bar',
      category: 'UI',
      description: 'Search input wired directly to a data collection query.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react', 'lucide-react'],
      properties: {
        placeholder: { type: 'string', label: 'Placeholder', default: 'Search records...' },
        collectionId: { type: 'collection', label: 'Target Collection', default: '' },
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
      const query = colId ? runtime.getSearchQuery(colId) : '';
      const isDark = runtime.project.theme.mode === 'dark';
      return (
        <div
          style={computeInlineStyle(instance)}
          className={`flex items-center gap-2 px-3 py-2 rounded-lg border w-full ${
            isDark ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300 text-slate-900'
          }`}
        >
          {renderLucideIcon('Search', 16, 'opacity-60')}
          <input
            type="search"
            value={query}
            placeholder={String(instance.props.placeholder || 'Search...')}
            onChange={(e) => colId && runtime.setSearchQuery(colId, e.target.value)}
            className="w-full bg-transparent text-sm outline-none"
          />
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'ui.progress_bar',
      name: 'Progress Bar',
      category: 'UI',
      description: 'Progress indicator from static percentage or live collection completion.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      properties: {
        label: { type: 'string', label: 'Label', default: 'Progress' },
        value: { type: 'number', label: 'Percentage (0-100)', default: 65, min: 0, max: 100 },
        collectionId: { type: 'collection', label: 'Collection (optional)', default: '' },
        booleanField: { type: 'string', label: 'Completion Field (optional)', default: '' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const colId = String(instance.dataBinding?.collectionId || instance.props.collectionId || '');
      const boolField = String(instance.props.booleanField || '');
      let pct = Number(instance.props.value ?? 65);
      if (colId && boolField) {
        const rows = runtime.getRecords(colId);
        if (rows.length > 0) {
          const done = rows.filter((r) => Boolean(r[boolField]) || r[boolField] === 'Done').length;
          pct = Math.round((done / rows.length) * 100);
        } else {
          pct = 0;
        }
      }
      pct = Math.max(0, Math.min(100, pct));
      const isDark = runtime.project.theme.mode === 'dark';
      return (
        <div style={computeInlineStyle(instance)} className="flex flex-col gap-1.5 w-full">
          <div className="flex items-center justify-between text-xs font-medium">
            <span>{String(instance.props.label || 'Progress')}</span>
            <span>{pct}%</span>
          </div>
          <div className={`w-full h-2.5 rounded-full overflow-hidden ${isDark ? 'bg-slate-700' : 'bg-slate-200'}`}>
            <div
              className="h-full rounded-full transition-all"
              style={{ width: `${pct}%`, backgroundColor: runtime.project.theme.primaryColor }}
            />
          </div>
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'ui.badge',
      name: 'Badge',
      category: 'UI',
      description: 'Compact status pill badge.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      properties: {
        text: { type: 'string', label: 'Badge Text', default: 'Active' },
        tone: { type: 'select', label: 'Tone', default: 'blue', options: ['blue', 'green', 'amber', 'red', 'slate'] },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const tones: Record<string, string> = {
        blue: 'bg-blue-100 text-blue-800',
        green: 'bg-emerald-100 text-emerald-800',
        amber: 'bg-amber-100 text-amber-800',
        red: 'bg-red-100 text-red-800',
        slate: 'bg-slate-200 text-slate-800',
      };
      const cls = tones[String(instance.props.tone || 'blue')] || tones.blue;
      return (
        <span style={computeInlineStyle(instance)} className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold w-fit ${cls}`}>
          {String(instance.props.text || 'Badge')}
        </span>
      );
    },
  },
  {
    manifest: {
      id: 'ui.notification',
      name: 'Notification Banner',
      category: 'UI',
      description: 'Dismissible inline info, success, or warning callout.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      properties: {
        title: { type: 'string', label: 'Title', default: 'Reminder' },
        message: { type: 'string', label: 'Message', default: 'All changes are saved locally on your device.' },
        variant: { type: 'select', label: 'Variant', default: 'info', options: ['info', 'success', 'warning'] },
      },
    },
    render: ({ instance, runtime }) => {
      const [dismissed, setDismissed] = useState(false);
      if (!isVisible(instance, runtime) || dismissed) return null;
      const v = String(instance.props.variant || 'info');
      const cls =
        v === 'success'
          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
          : v === 'warning'
            ? 'bg-amber-50 border-amber-200 text-amber-900'
            : 'bg-blue-50 border-blue-200 text-blue-900';
      return (
        <div style={computeInlineStyle(instance)} className={`border rounded-xl px-4 py-3 flex items-start justify-between gap-3 ${cls}`}>
          <div>
            <div className="text-sm font-semibold">{String(instance.props.title || '')}</div>
            <div className="text-xs opacity-90">{String(instance.props.message || '')}</div>
          </div>
          {!runtime.isDesignMode && (
            <button type="button" onClick={() => setDismissed(true)} className="text-xs opacity-60 hover:opacity-100">
              ✕
            </button>
          )}
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'ui.empty_state',
      name: 'Empty State',
      category: 'UI',
      description: 'Friendly placeholder displayed when no data exists.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react', 'lucide-react'],
      properties: {
        title: { type: 'string', label: 'Title', default: 'No items yet' },
        description: { type: 'string', label: 'Description', default: 'Add your first record to get started.' },
        icon: { type: 'icon', label: 'Icon', default: 'Inbox' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const isDark = runtime.project.theme.mode === 'dark';
      return (
        <div
          style={computeInlineStyle(instance)}
          className={`border border-dashed rounded-xl p-6 text-center flex flex-col items-center gap-2 ${
            isDark ? 'border-slate-700 text-slate-300' : 'border-slate-300 text-slate-600'
          }`}
        >
          <div className="opacity-50">{renderLucideIcon(instance.props.icon || 'Inbox', 28)}</div>
          <div className="text-sm font-semibold">{String(instance.props.title || 'Empty')}</div>
          <div className="text-xs opacity-75 max-w-xs">{String(instance.props.description || '')}</div>
        </div>
      );
    },
  },
];
