import React from 'react';
import type { TemplateDefinition } from '@templateforge/core';
import { computeInlineStyle, isVisible, renderLucideIcon } from '../runtime/helpers.js';

function makeActionTemplate(spec: {
  id: string;
  name: string;
  description: string;
  defaultLabel: string;
  icon: string;
  properties: TemplateDefinition['manifest']['properties'];
  buildParams: (props: Record<string, unknown>) => Record<string, unknown>;
}): TemplateDefinition<React.ReactNode> {
  return {
    manifest: {
      id: spec.id,
      name: spec.name,
      category: 'Action',
      description: spec.description,
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react', 'lucide-react'],
      properties: {
        label: { type: 'string', label: 'Trigger Label', default: spec.defaultLabel },
        ...spec.properties,
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      return (
        <button
          type="button"
          style={computeInlineStyle(instance, { borderColor: runtime.project.theme.primaryColor })}
          onClick={() => {
            if (runtime.isDesignMode) return;
            runtime.executeActionStep(spec.id, spec.buildParams(instance.props));
          }}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-sm font-medium hover:bg-slate-500/10 w-fit"
        >
          {renderLucideIcon(spec.icon, 15)}
          <span>{String(instance.props.label || spec.defaultLabel)}</span>
        </button>
      );
    },
  };
}

export const actionTemplates: Array<TemplateDefinition<React.ReactNode>> = [
  makeActionTemplate({
    id: 'action.navigate',
    name: 'Navigate Action',
    description: 'Navigates to another page in the application.',
    defaultLabel: 'Go to Page',
    icon: 'ArrowRightCircle',
    properties: {
      page: { type: 'page', label: 'Target Page', default: 'Dashboard' },
    },
    buildParams: (p) => ({ page: p.page }),
  }),
  makeActionTemplate({
    id: 'action.open_modal',
    name: 'Open Modal Action',
    description: 'Opens a modal dialog component by ID.',
    defaultLabel: 'Open Dialog',
    icon: 'Maximize2',
    properties: {
      modalId: { type: 'string', label: 'Modal Component ID', default: '' },
    },
    buildParams: (p) => ({ modalId: p.modalId }),
  }),
  makeActionTemplate({
    id: 'action.close_modal',
    name: 'Close Modal Action',
    description: 'Closes the active modal dialog.',
    defaultLabel: 'Close Dialog',
    icon: 'Minimize2',
    properties: {
      modalId: { type: 'string', label: 'Modal Component ID (optional)', default: '' },
    },
    buildParams: (p) => ({ modalId: p.modalId }),
  }),
  makeActionTemplate({
    id: 'action.create_record',
    name: 'Create Record Action',
    description: 'Creates a new record in the selected collection.',
    defaultLabel: 'Create Record',
    icon: 'PlusCircle',
    properties: {
      collectionId: { type: 'collection', label: 'Collection', default: '' },
      formId: { type: 'string', label: 'Source Form ID', default: '' },
    },
    buildParams: (p) => ({ collectionId: p.collectionId, formId: p.formId }),
  }),
  makeActionTemplate({
    id: 'action.update_record',
    name: 'Update Record Action',
    description: 'Updates an existing record in a collection.',
    defaultLabel: 'Update Record',
    icon: 'Edit3',
    properties: {
      collectionId: { type: 'collection', label: 'Collection', default: '' },
      recordId: { type: 'string', label: 'Record ID', default: '' },
    },
    buildParams: (p) => ({ collectionId: p.collectionId, recordId: p.recordId }),
  }),
  makeActionTemplate({
    id: 'action.delete_record',
    name: 'Delete Record Action',
    description: 'Deletes a record from a collection.',
    defaultLabel: 'Delete Record',
    icon: 'Trash2',
    properties: {
      collectionId: { type: 'collection', label: 'Collection', default: '' },
      recordId: { type: 'string', label: 'Record ID', default: '' },
    },
    buildParams: (p) => ({ collectionId: p.collectionId, recordId: p.recordId }),
  }),
  makeActionTemplate({
    id: 'action.read_records',
    name: 'Read Records Count Action',
    description: 'Reads records count from a collection into a variable.',
    defaultLabel: 'Refresh Count',
    icon: 'RefreshCw',
    properties: {
      collectionId: { type: 'collection', label: 'Collection', default: '' },
      variable: { type: 'string', label: 'Target Variable', default: 'recordsCount' },
    },
    buildParams: (p) => ({ collectionId: p.collectionId, variable: p.variable }),
  }),
  makeActionTemplate({
    id: 'action.show_notification',
    name: 'Show Notification Action',
    description: 'Displays a toast alert notification.',
    defaultLabel: 'Show Alert',
    icon: 'Bell',
    properties: {
      message: { type: 'string', label: 'Message', default: 'Operation completed successfully!' },
      variant: { type: 'select', label: 'Variant', default: 'success', options: ['info', 'success', 'warning', 'error'] },
    },
    buildParams: (p) => ({ message: p.message, variant: p.variant }),
  }),
  makeActionTemplate({
    id: 'action.update_variable',
    name: 'Update Variable Action',
    description: 'Updates an application runtime variable.',
    defaultLabel: 'Set Variable',
    icon: 'Sliders',
    properties: {
      variable: { type: 'string', label: 'Variable Name', default: 'status' },
      value: { type: 'string', label: 'Value', default: 'active' },
    },
    buildParams: (p) => ({ variable: p.variable, value: p.value }),
  }),
  makeActionTemplate({
    id: 'action.calculate_sum',
    name: 'Calculate Sum Action',
    description: 'Calculates sum of a numeric collection field into a variable.',
    defaultLabel: 'Calculate Total',
    icon: 'Calculator',
    properties: {
      collectionId: { type: 'collection', label: 'Collection', default: '' },
      field: { type: 'field', label: 'Numeric Field', default: 'amount' },
      variable: { type: 'string', label: 'Result Variable', default: 'calculatedSum' },
    },
    buildParams: (p) => ({ collectionId: p.collectionId, field: p.field, variable: p.variable }),
  }),
  makeActionTemplate({
    id: 'action.calculate_average',
    name: 'Calculate Average Action',
    description: 'Calculates average of a numeric collection field into a variable.',
    defaultLabel: 'Calculate Average',
    icon: 'Percent',
    properties: {
      collectionId: { type: 'collection', label: 'Collection', default: '' },
      field: { type: 'field', label: 'Numeric Field', default: 'amount' },
      variable: { type: 'string', label: 'Result Variable', default: 'calculatedAvg' },
    },
    buildParams: (p) => ({ collectionId: p.collectionId, field: p.field, variable: p.variable }),
  }),
  makeActionTemplate({
    id: 'action.export_data',
    name: 'Export Data Action',
    description: 'Exports collection records as CSV.',
    defaultLabel: 'Export Records',
    icon: 'FileSpreadsheet',
    properties: {
      collectionId: { type: 'collection', label: 'Collection', default: '' },
    },
    buildParams: (p) => ({ collectionId: p.collectionId }),
  }),
];
