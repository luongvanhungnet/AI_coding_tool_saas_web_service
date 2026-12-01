import React, { useRef, useState } from 'react';
import type { TemplateDefinition } from '@templateforge/core';
import {
  computeInlineStyle,
  isVisible,
  renderLucideIcon,
  triggerCsvDownload,
} from '../runtime/helpers.js';

export const deviceTemplates: Array<TemplateDefinition<React.ReactNode>> = [
  {
    manifest: {
      id: 'device.local_storage',
      name: 'Local Storage Banner',
      category: 'Device',
      description: 'Displays device local-first persistence indicator with reset button.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react', 'lucide-react'],
      properties: {
        label: { type: 'string', label: 'Label', default: 'Offline-Ready Local Storage Enabled' },
      },
    },
    render: ({ instance, runtime }) => {
      if (!isVisible(instance, runtime)) return null;
      return (
        <div
          style={computeInlineStyle(instance)}
          className="border rounded-xl px-3.5 py-2.5 text-xs flex items-center justify-between gap-3 border-emerald-500/30 bg-emerald-500/10"
        >
          <div className="flex items-center gap-2 font-medium">
            {renderLucideIcon('HardDrive', 15)}
            <span>{String(instance.props.label || 'Local Storage Active')}</span>
          </div>
          <span className="opacity-75">Auto-saved locally</span>
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'device.camera',
      name: 'Camera Capture',
      category: 'Device',
      description: 'Capture photo/receipt via device camera or image input on Web & Android.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react', 'lucide-react'],
      properties: {
        label: { type: 'string', label: 'Button Label', default: 'Capture Receipt Photo' },
      },
    },
    render: ({ instance, runtime }) => {
      const [previewUrl, setPreviewUrl] = useState<string>('');
      const inputRef = useRef<HTMLInputElement>(null);
      if (!isVisible(instance, runtime)) return null;
      return (
        <div style={computeInlineStyle(instance)} className="flex flex-col gap-2">
          <input
            ref={inputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const reader = new FileReader();
              reader.onload = () => {
                if (typeof reader.result === 'string') {
                  setPreviewUrl(reader.result);
                  runtime.showNotification(`Captured ${file.name}`, 'success');
                }
              };
              reader.readAsDataURL(file);
            }}
          />
          <button
            type="button"
            onClick={() => !runtime.isDesignMode && inputRef.current?.click()}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-sm font-medium w-fit hover:bg-slate-500/10"
          >
            {renderLucideIcon('Camera', 15)}
            <span>{String(instance.props.label || 'Take Photo')}</span>
          </button>
          {previewUrl && <img src={previewUrl} alt="Captured" className="h-32 w-48 object-cover rounded-lg border" />}
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'device.file_picker',
      name: 'File Picker',
      category: 'Device',
      description: 'Select local documents or CSV/JSON files.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react', 'lucide-react'],
      properties: {
        label: { type: 'string', label: 'Button Label', default: 'Choose File' },
        accept: { type: 'string', label: 'Accepted MIME/Ext', default: '.csv,.json,.txt' },
      },
    },
    render: ({ instance, runtime }) => {
      const [selectedName, setSelectedName] = useState('');
      const inputRef = useRef<HTMLInputElement>(null);
      if (!isVisible(instance, runtime)) return null;
      return (
        <div style={computeInlineStyle(instance)} className="flex items-center gap-3">
          <input
            ref={inputRef}
            type="file"
            accept={String(instance.props.accept || '.csv,.json')}
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                setSelectedName(file.name);
                runtime.showNotification(`Selected ${file.name}`, 'info');
              }
            }}
          />
          <button
            type="button"
            onClick={() => !runtime.isDesignMode && inputRef.current?.click()}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-sm font-medium hover:bg-slate-500/10"
          >
            {renderLucideIcon('FolderOpen', 15)}
            <span>{String(instance.props.label || 'Choose File')}</span>
          </button>
          {selectedName && <span className="text-xs opacity-75">{selectedName}</span>}
        </div>
      );
    },
  },
  {
    manifest: {
      id: 'device.file_download',
      name: 'File Download',
      category: 'Device',
      description: 'Download collection data directly to device Downloads folder.',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react', 'lucide-react'],
      properties: {
        label: { type: 'string', label: 'Button Label', default: 'Download Report' },
        collectionId: { type: 'collection', label: 'Collection', default: '' },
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
      return (
        <button
          type="button"
          style={computeInlineStyle(instance)}
          onClick={() => {
            if (runtime.isDesignMode || !colId) return;
            triggerCsvDownload(`${colId}-report.csv`, runtime.exportCsv(colId));
            runtime.showNotification('Report downloaded.', 'success');
          }}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-sm font-medium w-fit hover:bg-slate-500/10"
        >
          {renderLucideIcon('FileDown', 15)}
          <span>{String(instance.props.label || 'Download Report')}</span>
        </button>
      );
    },
  },
  {
    manifest: {
      id: 'device.share_file',
      name: 'Share File',
      category: 'Device',
      description: 'Share summary report via Web Share API / Android Share Sheet (with clipboard fallback).',
      version: '1.0.0',
      platforms: ['web', 'android'],
      dependencies: ['react', 'lucide-react'],
      properties: {
        label: { type: 'string', label: 'Button Label', default: 'Share Report' },
        collectionId: { type: 'collection', label: 'Collection', default: '' },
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
      return (
        <button
          type="button"
          style={computeInlineStyle(instance)}
          onClick={async () => {
            if (runtime.isDesignMode) return;
            const csv = colId ? runtime.exportCsv(colId) : runtime.exportBackup();
            if (typeof navigator !== 'undefined' && navigator.share) {
              try {
                await navigator.share({ title: runtime.project.name, text: csv.slice(0, 1000) });
                return;
              } catch {
                // fall through to clipboard
              }
            }
            if (typeof navigator !== 'undefined' && navigator.clipboard) {
              await navigator.clipboard.writeText(csv);
              runtime.showNotification('Report copied to clipboard for sharing.', 'success');
            }
          }}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border text-sm font-medium w-fit hover:bg-slate-500/10"
        >
          {renderLucideIcon('Share2', 15)}
          <span>{String(instance.props.label || 'Share Report')}</span>
        </button>
      );
    },
  },
];
