import React from 'react';
import type { TemplateDefinition } from '@templateforge/core';
import { computeInlineStyle, isVisible, renderLucideIcon } from '../runtime/helpers.js';

export const layoutTemplates: Array<TemplateDefinition<React.ReactNode>> = [
  {
    manifest: {
      id: 'layout.page',
      name: 'Page Section',
      category: 'Layout',
      description: 'Top-level vertical page section with optional title and padding.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      isContainer: true,
      dependencies: ['react'],
      properties: {
        title: { type: 'string', label: 'Section Title', default: '' },
        gap: { type: 'number', label: 'Gap (px)', default: 16, min: 0, max: 64 },
      },
    },
    render: ({ instance, runtime, children }) => {
      if (!isVisible(instance, runtime)) return null;
      const title = String(instance.props.title || '');
      const gap = Number(instance.props.gap ?? 16);
      return (
        <section style={computeInlineStyle(instance, { gap: `${gap}px` })} className="flex flex-col w-full">
          {title && <h2 className="text-lg font-semibold tracking-tight">{title}</h2>}
          {children}
        </section>
      );
    },
  },
  {
    manifest: {
      id: 'layout.container',
      name: 'Container',
      category: 'Layout',
      description: 'Centered max-width container for structured content.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      isContainer: true,
      dependencies: ['react'],
      properties: {
        maxWidth: { type: 'select', label: 'Max Width', default: 'max-w-5xl', options: ['max-w-xl', 'max-w-3xl', 'max-w-5xl', 'max-w-full'] },
        padding: { type: 'number', label: 'Padding (px)', default: 16, min: 0, max: 64 },
      },
    },
    render: ({ instance, runtime, children }) => {
      if (!isVisible(instance, runtime)) return null;
      const maxW = String(instance.props.maxWidth || 'max-w-5xl');
      const pad = Number(instance.props.padding ?? 16);
      return (
        <div
          style={computeInlineStyle(instance, { padding: `${pad}px` })}
          className={`w-full mx-auto flex flex-col gap-4 ${maxW}`}
        >
          {children}
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'layout.row',
      name: 'Row',
      category: 'Layout',
      description: 'Responsive horizontal flex row that wraps cleanly on small screens.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      isContainer: true,
      dependencies: ['react'],
      properties: {
        gap: { type: 'number', label: 'Gap (px)', default: 12, min: 0, max: 48 },
        justify: { type: 'select', label: 'Justify', default: 'start', options: ['start', 'center', 'between', 'end'] },
        align: { type: 'select', label: 'Align', default: 'stretch', options: ['stretch', 'start', 'center', 'end'] },
      },
    },
    render: ({ instance, runtime, children }) => {
      if (!isVisible(instance, runtime)) return null;
      const gap = Number(instance.props.gap ?? 12);
      const justifyMap: Record<string, string> = {
        start: 'justify-start',
        center: 'justify-center',
        between: 'justify-between',
        end: 'justify-end',
      };
      const alignMap: Record<string, string> = {
        stretch: 'items-stretch',
        start: 'items-start',
        center: 'items-center',
        end: 'items-end',
      };
      return (
        <div
          style={computeInlineStyle(instance, { gap: `${gap}px` })}
          className={`flex flex-wrap w-full ${justifyMap[String(instance.props.justify || 'start')]} ${alignMap[String(instance.props.align || 'stretch')]}`}
        >
          {children}
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'layout.column',
      name: 'Column',
      category: 'Layout',
      description: 'Vertical stack column container.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      isContainer: true,
      dependencies: ['react'],
      properties: {
        gap: { type: 'number', label: 'Gap (px)', default: 12, min: 0, max: 48 },
      },
    },
    render: ({ instance, runtime, children }) => {
      if (!isVisible(instance, runtime)) return null;
      const gap = Number(instance.props.gap ?? 12);
      return (
        <div style={computeInlineStyle(instance, { gap: `${gap}px` })} className="flex flex-col flex-1 min-w-0">
          {children}
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'layout.grid',
      name: 'Responsive Grid',
      category: 'Layout',
      description: 'Multi-column grid that automatically adapts across mobile, tablet, and desktop.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      isContainer: true,
      dependencies: ['react'],
      properties: {
        columns: { type: 'number', label: 'Columns (Desktop)', default: 3, min: 1, max: 6 },
        gap: { type: 'number', label: 'Gap (px)', default: 16, min: 0, max: 48 },
      },
    },
    render: ({ instance, runtime, children }) => {
      if (!isVisible(instance, runtime)) return null;
      const cols = Math.max(1, Math.min(6, Number(instance.props.columns ?? 3)));
      const gap = Number(instance.props.gap ?? 16);
      const colClasses: Record<number, string> = {
        1: 'grid-cols-1',
        2: 'grid-cols-1 md:grid-cols-2',
        3: 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3',
        4: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4',
        5: 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-5',
        6: 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6',
      };
      return (
        <div
          style={computeInlineStyle(instance, { gap: `${gap}px` })}
          className={`grid w-full ${colClasses[cols] || 'grid-cols-1 md:grid-cols-3'}`}
        >
          {children}
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'layout.card',
      name: 'Card',
      category: 'Layout',
      description: 'Elevated surface card with optional title and subtitle.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      isContainer: true,
      dependencies: ['react'],
      properties: {
        title: { type: 'string', label: 'Card Title', default: 'Section' },
        subtitle: { type: 'string', label: 'Subtitle', default: '' },
      },
    },
    render: ({ instance, runtime, children }) => {
      if (!isVisible(instance, runtime)) return null;
      const isDark = runtime.project.theme.mode === 'dark';
      const title = String(instance.props.title || '');
      const subtitle = String(instance.props.subtitle || '');
      return (
        <div
          style={computeInlineStyle(instance, {
            backgroundColor: instance.style.background || runtime.project.theme.surfaceColor,
            borderRadius: `${runtime.project.theme.borderRadius}px`,
          })}
          className={`rounded-xl border p-4 shadow-sm flex flex-col gap-3 ${
            isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
          }`}
        >
          {(title || subtitle) && (
            <div className="flex flex-col gap-0.5">
              {title && <h3 className="text-base font-semibold">{title}</h3>}
              {subtitle && (
                <p className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>{subtitle}</p>
              )}
            </div>
          )}
          <div className="flex flex-col gap-3">{children}</div>
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'layout.header',
      name: 'Header Bar',
      category: 'Layout',
      description: 'Top application header bar with title, subtitle, and quick page navigation.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react', 'lucide-react'],
      properties: {
        title: { type: 'string', label: 'Title', default: 'App Title' },
        subtitle: { type: 'string', label: 'Subtitle', default: '' },
        showPages: { type: 'boolean', label: 'Show Page Links', default: true },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const { theme, pages } = runtime.project;
      const isDark = theme.mode === 'dark';
      const title = String(instance.props.title || runtime.project.name);
      const subtitle = String(instance.props.subtitle || '');
      const showPages = instance.props.showPages !== false;

      return (
        <header
          style={computeInlineStyle(instance, {
            backgroundColor: instance.style.background || theme.surfaceColor,
            borderRadius: `${theme.borderRadius}px`,
          })}
          className={`w-full border px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${
            isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <span
              className="w-8 h-8 rounded-lg flex items-center justify-center text-white font-bold text-sm"
              style={{ backgroundColor: theme.primaryColor }}
            >
              {title.charAt(0).toUpperCase()}
            </span>
            <div>
              <div className="font-semibold text-base leading-tight">{title}</div>
              {subtitle && (
                <div className={`text-xs ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>{subtitle}</div>
              )}
            </div>
          </div>
          {showPages && pages.length > 1 && (
            <nav className="flex flex-wrap items-center gap-1.5">
              {pages.map((p) => {
                const active = p.id === runtime.activePageId;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => runtime.navigate(p.id)}
                    style={active ? { backgroundColor: theme.primaryColor, color: '#ffffff' } : undefined}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                      active
                        ? ''
                        : isDark
                          ? 'text-slate-300 hover:bg-slate-800'
                          : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {p.name}
                  </button>
                );
              })}
            </nav>
          )}
        </header>
      );
    },
  },
  {
    manifest: {
      id: 'layout.sidebar',
      name: 'Sidebar Navigation',
      category: 'Layout',
      description: 'Navigation menu listing all application pages.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      aliases: ['navigation.sidebar'],
      dependencies: ['react', 'lucide-react'],
      properties: {
        title: { type: 'string', label: 'Menu Title', default: 'Navigation' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const { theme, pages } = runtime.project;
      const isDark = theme.mode === 'dark';
      return (
        <aside
          style={computeInlineStyle(instance, {
            backgroundColor: instance.style.background || theme.surfaceColor,
            borderRadius: `${theme.borderRadius}px`,
          })}
          className={`border p-3 flex flex-col gap-1.5 ${
            isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
          }`}
        >
          <div className={`text-xs font-semibold uppercase tracking-wider px-2 pb-1 ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
            {String(instance.props.title || 'Navigation')}
          </div>
          <div className="flex flex-wrap sm:flex-col gap-1">
            {pages.map((p) => {
              const active = p.id === runtime.activePageId;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => runtime.navigate(p.id)}
                  style={active ? { backgroundColor: theme.primaryColor, color: '#ffffff' } : undefined}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium text-left transition ${
                    active
                      ? ''
                      : isDark
                        ? 'text-slate-300 hover:bg-slate-800'
                        : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {renderLucideIcon(p.icon || 'FileText', 15)}
                  <span>{p.name}</span>
                </button>
              );
            })}
          </div>
        </aside>
      );
    },
  },
  {
    manifest: {
      id: 'layout.bottom_nav',
      name: 'Bottom Navigation',
      category: 'Layout',
      description: 'Mobile-friendly bottom tab bar switching between app pages.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react', 'lucide-react'],
      properties: {
        maxItems: { type: 'number', label: 'Max Items', default: 5, min: 2, max: 6 },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const { theme, pages } = runtime.project;
      const isDark = theme.mode === 'dark';
      const maxItems = Number(instance.props.maxItems ?? 5);
      return (
        <nav
          style={computeInlineStyle(instance, {
            backgroundColor: instance.style.background || theme.surfaceColor,
            borderRadius: `${theme.borderRadius}px`,
          })}
          className={`w-full border px-2 py-1.5 flex items-center justify-around gap-1 ${
            isDark ? 'border-slate-700 text-slate-200' : 'border-slate-200 text-slate-700'
          }`}
        >
          {pages.slice(0, maxItems).map((p) => {
            const active = p.id === runtime.activePageId;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => runtime.navigate(p.id)}
                style={active ? { color: theme.primaryColor } : undefined}
                className="flex flex-col items-center gap-0.5 px-3 py-1 rounded-lg text-xs font-medium"
              >
                {renderLucideIcon(p.icon || 'Circle', 18)}
                <span className="truncate max-w-[80px]">{p.name}</span>
              </button>
            );
          })}
        </nav>
      );
    },
  },
  {
    manifest: {
      id: 'layout.tabs',
      name: 'Tab Navigation',
      category: 'Layout',
      description: 'Horizontal tab strip switching between app pages.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      properties: {
        variant: { type: 'select', label: 'Style', default: 'underline', options: ['underline', 'pills'] },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const { theme, pages } = runtime.project;
      const isDark = theme.mode === 'dark';
      const variant = String(instance.props.variant || 'underline');
      return (
        <div
          style={computeInlineStyle(instance)}
          className={`flex flex-wrap gap-1 ${variant === 'underline' ? (isDark ? 'border-b border-slate-700' : 'border-b border-slate-200') : ''}`}
        >
          {pages.map((p) => {
            const active = p.id === runtime.activePageId;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => runtime.navigate(p.id)}
                style={
                  active
                    ? variant === 'pills'
                      ? { backgroundColor: theme.primaryColor, color: '#ffffff' }
                      : { borderBottom: `2px solid ${theme.primaryColor}`, color: theme.primaryColor }
                    : undefined
                }
                className={`px-3 py-2 text-sm font-medium transition ${
                  variant === 'pills' ? 'rounded-lg' : '-mb-px'
                }`}
              >
                {p.name}
              </button>
            );
          })}
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'layout.modal',
      name: 'Modal Dialog',
      category: 'Layout',
      description: 'Popup modal container opened via action.open_modal.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      isContainer: true,
      dependencies: ['react'],
      properties: {
        title: { type: 'string', label: 'Modal Title', default: 'Dialog' },
        alwaysShowInDesign: { type: 'boolean', label: 'Show in Design Mode', default: true },
      },
    },
    render: ({ instance, runtime, children }) => {
      if (!isVisible(instance, runtime)) return null;
      const isOpen = runtime.isModalOpen(instance.id);
      const show = runtime.isDesignMode ? instance.props.alwaysShowInDesign !== false : isOpen;
      if (!show) return null;
      const isDark = runtime.project.theme.mode === 'dark';
      const title = String(instance.props.title || 'Dialog');

      const box = (
        <div
          style={computeInlineStyle(instance, {
            backgroundColor: runtime.project.theme.surfaceColor,
            borderRadius: `${runtime.project.theme.borderRadius}px`,
          })}
          className={`border rounded-xl p-4 shadow-xl w-full max-w-lg ${
            isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
          }`}
        >
          <div className="flex items-center justify-between pb-2 mb-3 border-b border-slate-200/30">
            <h4 className="font-semibold text-base">{title}</h4>
            <button
              type="button"
              onClick={() => runtime.closeModal(instance.id)}
              className="text-xs px-2 py-1 rounded hover:bg-slate-500/15"
            >
              Close
            </button>
          </div>
          <div className="flex flex-col gap-3">{children}</div>
        </div>
      );

      if (runtime.isDesignMode) {
        return <div className="border-2 border-dashed border-indigo-400/50 rounded-xl p-2">{box}</div>;
      }
      return (
        <div className="fixed inset-0 z-40 bg-black/50 flex items-center justify-center p-4">
          {box}
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'layout.divider',
      name: 'Divider',
      category: 'Layout',
      description: 'Horizontal divider line with optional label.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      properties: {
        label: { type: 'string', label: 'Label', default: '' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const isDark = runtime.project.theme.mode === 'dark';
      const label = String(instance.props.label || '');
      return (
        <div style={computeInlineStyle(instance)} className="flex items-center gap-3 my-1 w-full">
          <div className={`h-px flex-1 ${isDark ? 'bg-slate-700' : 'bg-slate-200'}`} />
          {label && (
            <span className={`text-xs font-medium ${isDark ? 'text-slate-400' : 'text-slate-500'}`}>
              {label}
            </span>
          )}
          {label && <div className={`h-px flex-1 ${isDark ? 'bg-slate-700' : 'bg-slate-200'}`} />}
        </div>
      );
    },
  },
];
