import React from 'react';
import * as LucideIcons from 'lucide-react';
import {
  ComponentInstance,
  evaluateCondition,
  RuntimeActionDispatcher,
  ThemeConfig,
} from '@templateforge/core';

export function formatCurrency(value: number, theme: ThemeConfig): string {
  const num = Number.isFinite(value) ? value : 0;
  try {
    return new Intl.NumberFormat(theme.locale || 'en-US', {
      style: 'currency',
      currency: theme.currency || 'USD',
      maximumFractionDigits: theme.currency === 'VND' || theme.currency === 'JPY' ? 0 : 2,
    }).format(num);
  } catch {
    return `${theme.currency || '$'} ${num.toFixed(2)}`;
  }
}

export function formatDisplayValue(
  raw: number,
  format: unknown,
  theme: ThemeConfig,
): string {
  const fmt = String(format || 'currency');
  if (fmt === 'currency') return formatCurrency(raw, theme);
  if (fmt === 'percent') return `${raw.toFixed(1)}%`;
  if (fmt === 'integer') return String(Math.round(raw));
  return Number.isInteger(raw) ? String(raw) : raw.toFixed(2);
}

export function computeInlineStyle(
  instance: ComponentInstance,
  extra?: React.CSSProperties,
): React.CSSProperties {
  const s = instance.style || {};
  return {
    ...(s.color ? { color: s.color } : {}),
    ...(s.background ? { background: s.background } : {}),
    ...(s.fontSize ? { fontSize: s.fontSize } : {}),
    ...(s.fontWeight ? { fontWeight: s.fontWeight } : {}),
    ...(s.textAlign ? { textAlign: s.textAlign } : {}),
    ...(s.width ? { width: s.width } : {}),
    ...(s.height ? { height: s.height } : {}),
    ...(s.margin ? { margin: s.margin } : {}),
    ...(s.padding ? { padding: s.padding } : {}),
    ...(s.border ? { border: s.border } : {}),
    ...(s.borderRadius ? { borderRadius: s.borderRadius } : {}),
    ...extra,
  };
}

export function isVisible(
  instance: ComponentInstance,
  runtime: RuntimeActionDispatcher,
): boolean {
  if (runtime.isDesignMode) return true;
  if (!instance.visibility) return true;
  const vars: Record<string, unknown> = {};
  for (const key of Object.keys(runtime.project.variables)) {
    vars[key] = runtime.getVariable(key);
  }
  return evaluateCondition(instance.visibility, { variables: vars });
}

export function renderLucideIcon(
  name: unknown,
  size = 18,
  className = '',
): React.ReactNode {
  const key = String(name || 'Circle');
  const IconComp = (LucideIcons as unknown as Record<string, React.ComponentType<{ size?: number; className?: string }>>)[key]
    || LucideIcons.Circle;
  return <IconComp size={size} className={className} />;
}

export function triggerCsvDownload(filename: string, csvText: string): void {
  if (typeof document === 'undefined' || typeof Blob === 'undefined') return;
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function triggerTextDownload(filename: string, content: string, mime = 'application/json'): void {
  if (typeof document === 'undefined' || typeof Blob === 'undefined') return;
  const blob = new Blob([content], { type: `${mime};charset=utf-8;` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
