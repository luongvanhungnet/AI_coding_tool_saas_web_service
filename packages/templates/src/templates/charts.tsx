import React from 'react';
import type { TemplateDefinition } from '@templateforge/core';
import { computeInlineStyle, formatCurrency, isVisible } from '../runtime/helpers.js';

const CHART_COLORS = ['#2563EB', '#0EA5E9', '#10B981', '#F59E0B', '#EF4444', '#8B5CF6', '#EC4899'];

function getChartData(
  runtime: any,
  instance: any,
): Array<{ label: string; value: number }> {
  const colId = String(
    instance.dataBinding?.collectionId ||
      instance.props.collectionId ||
      runtime.project.collections[0]?.id ||
      '',
  );
  if (!colId) {
    return [
      { label: 'Food', value: 120 },
      { label: 'Transport', value: 65 },
      { label: 'Utilities', value: 90 },
    ];
  }
  const groupField = String(instance.dataBinding?.groupByField || instance.props.groupByField || 'category');
  const valueField = String(instance.dataBinding?.field || instance.props.valueField || 'amount');
  const grouped = runtime.groupAggregate(colId, groupField, valueField, 'sum');
  return grouped.length > 0 ? grouped : [{ label: 'No data', value: 0 }];
}

export const visualizationTemplates: Array<TemplateDefinition<React.ReactNode>> = [
  {
    manifest: {
      id: 'chart.line',
      name: 'Line Chart',
      category: 'Visualization',
      description: 'Lightweight SVG trend line chart bound to a data collection.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      properties: {
        title: { type: 'string', label: 'Chart Title', default: 'Trend Over Time' },
        collectionId: { type: 'collection', label: 'Collection', default: '' },
        groupByField: { type: 'field', label: 'X-Axis Field', default: 'date' },
        valueField: { type: 'field', label: 'Y-Axis Field', default: 'amount' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const data = getChartData(runtime, instance);
      const isDark = runtime.project.theme.mode === 'dark';
      const maxVal = Math.max(1, ...data.map((d) => d.value));
      const width = 420;
      const height = 180;
      const pad = 28;
      const points = data.map((d, i) => {
        const x = data.length === 1 ? width / 2 : pad + (i / (data.length - 1)) * (width - pad * 2);
        const y = height - pad - (d.value / maxVal) * (height - pad * 2);
        return { x, y, ...d };
      });
      const pathD = points.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');

      return (
        <div
          style={computeInlineStyle(instance, {
            backgroundColor: runtime.project.theme.surfaceColor,
            borderRadius: `${runtime.project.theme.borderRadius}px`,
          })}
          className={`border rounded-xl p-4 shadow-sm ${
            isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
          }`}
        >
          <div className="text-sm font-semibold mb-2">{String(instance.props.title || 'Line Chart')}</div>
          <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-44 overflow-visible">
            <line x1={pad} y1={height - pad} x2={width - pad} y2={height - pad} stroke="currentColor" strokeOpacity={0.15} />
            <path d={pathD} fill="none" stroke={runtime.project.theme.primaryColor} strokeWidth={3} strokeLinecap="round" />
            {points.map((p, idx) => (
              <g key={idx}>
                <circle cx={p.x} cy={p.y} r={4.5} fill={runtime.project.theme.primaryColor} />
                <text x={p.x} y={height - 8} textAnchor="middle" fontSize="10" fill="currentColor" opacity={0.7}>
                  {p.label.slice(0, 10)}
                </text>
              </g>
            ))}
          </svg>
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'chart.bar',
      name: 'Bar Chart',
      category: 'Visualization',
      description: 'Grouped SVG bar chart summarizing values by category.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      properties: {
        title: { type: 'string', label: 'Chart Title', default: 'Breakdown by Category' },
        collectionId: { type: 'collection', label: 'Collection', default: '' },
        groupByField: { type: 'field', label: 'Category Field', default: 'category' },
        valueField: { type: 'field', label: 'Value Field', default: 'amount' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const data = getChartData(runtime, instance);
      const isDark = runtime.project.theme.mode === 'dark';
      const maxVal = Math.max(1, ...data.map((d) => d.value));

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
          <div className="text-sm font-semibold">{String(instance.props.title || 'Bar Chart')}</div>
          <div className="flex flex-col gap-2">
            {data.map((d, idx) => {
              const pct = Math.max(4, Math.round((d.value / maxVal) * 100));
              return (
                <div key={d.label} className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium truncate">{d.label}</span>
                    <span className="font-semibold">{formatCurrency(d.value, runtime.project.theme)}</span>
                  </div>
                  <div className={`h-3 w-full rounded-full overflow-hidden ${isDark ? 'bg-slate-800' : 'bg-slate-100'}`}>
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: CHART_COLORS[idx % CHART_COLORS.length],
                      }}
                    />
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
      id: 'chart.pie',
      name: 'Pie Chart',
      category: 'Visualization',
      description: 'Donut/Pie chart calculating proportional breakdown across categories.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      properties: {
        title: { type: 'string', label: 'Chart Title', default: 'Spending Breakdown' },
        collectionId: { type: 'collection', label: 'Collection', default: '' },
        groupByField: { type: 'field', label: 'Category Field', default: 'category' },
        valueField: { type: 'field', label: 'Value Field', default: 'amount' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      const data = getChartData(runtime, instance);
      const isDark = runtime.project.theme.mode === 'dark';
      const total = data.reduce((sum, d) => sum + Math.max(0, d.value), 0);
      const radius = 52;
      const circ = 2 * Math.PI * radius;
      let cumulative = 0;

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
          <div className="text-sm font-semibold">{String(instance.props.title || 'Pie Chart')}</div>
          <div className="flex flex-wrap items-center gap-5">
            <svg width="140" height="140" viewBox="0 0 140 140" className="shrink-0">
              {total === 0 ? (
                <circle cx="70" cy="70" r={radius} fill="none" stroke="#94A3B8" strokeWidth="22" opacity="0.3" />
              ) : (
                data.map((d, idx) => {
                  const frac = Math.max(0, d.value) / total;
                  const segLen = frac * circ;
                  const dashOffset = -cumulative * circ;
                  cumulative += frac;
                  return (
                    <circle
                      key={d.label}
                      cx="70"
                      cy="70"
                      r={radius}
                      fill="none"
                      stroke={CHART_COLORS[idx % CHART_COLORS.length]}
                      strokeWidth="24"
                      strokeDasharray={`${segLen} ${circ - segLen}`}
                      strokeDashoffset={dashOffset}
                      transform="rotate(-90 70 70)"
                    />
                  );
                })
              )}
              <text x="70" y="74" textAnchor="middle" fontSize="11" fontWeight="bold" fill="currentColor">
                {data.length} grp
              </text>
            </svg>
            <div className="flex flex-col gap-1.5 flex-1 min-w-[140px]">
              {data.map((d, idx) => {
                const pct = total > 0 ? Math.round((d.value / total) * 100) : 0;
                return (
                  <div key={d.label} className="flex items-center justify-between text-xs gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                      />
                      <span className="truncate">{d.label}</span>
                    </div>
                    <span className="font-semibold whitespace-nowrap">{pct}%</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'chart.stats_card',
      name: 'Statistics Card',
      category: 'Visualization',
      description: 'Metric card displaying aggregate statistics from a collection.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react'],
      properties: {
        title: { type: 'string', label: 'Metric Title', default: 'Average Amount' },
        collectionId: { type: 'collection', label: 'Collection', default: '' },
        field: { type: 'field', label: 'Numeric Field', default: 'amount' },
        aggregation: { type: 'select', label: 'Aggregation', default: 'avg', options: ['sum', 'avg', 'count', 'min', 'max'] },
        format: { type: 'select', label: 'Format', default: 'currency', options: ['currency', 'number', 'integer'] },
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
      const agg = (instance.dataBinding?.aggregation || instance.props.aggregation || 'avg') as
        | 'sum'
        | 'avg'
        | 'count'
        | 'min'
        | 'max';
      const val = colId ? runtime.aggregate(colId, field, agg) : 0;
      const isDark = runtime.project.theme.mode === 'dark';
      const formatted =
        instance.props.format === 'integer'
          ? String(Math.round(val))
          : instance.props.format === 'number'
            ? val.toFixed(2)
            : formatCurrency(val, runtime.project.theme);
      return (
        <div
          style={computeInlineStyle(instance, {
            backgroundColor: runtime.project.theme.surfaceColor,
            borderRadius: `${runtime.project.theme.borderRadius}px`,
          })}
          className={`border rounded-xl p-4 shadow-sm ${
            isDark ? 'border-slate-700 text-slate-100' : 'border-slate-200 text-slate-900'
          }`}
        >
          <div className="text-xs opacity-70 font-medium">{String(instance.props.title || 'Stat')}</div>
          <div className="text-2xl font-bold mt-1" style={{ color: runtime.project.theme.primaryColor }}>
            {formatted}
          </div>
        </div>
      );
    },
  },
];
