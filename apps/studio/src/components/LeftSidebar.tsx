import React, { useMemo, useState } from 'react';
import { useDraggable } from '@dnd-kit/core';
import {
  ChevronDown,
  ChevronRight,
  FileText,
  Image as ImageIcon,
  Layers,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { defaultRegistry } from '@templateforge/templates';
import type { TemplateManifest } from '@templateforge/core';
import { useStudioStore } from '../store/useStudioStore';

const CATEGORIES = [
  'Ecommerce',
  'Layout',
  'UI',
  'Data',
  'Business',
  'Visualization',
  'Action',
  'Device',
  'Auth',
] as const;

const DraggableTemplateItem: React.FC<{
  manifest: TemplateManifest;
  onAdd: (templateId: string) => void;
}> = ({ manifest, onAdd }) => {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `palette:${manifest.id}`,
    data: { type: 'palette-template', templateId: manifest.id },
  });

  return (
    <div
      ref={setNodeRef}
      className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border border-slate-800 bg-slate-950/60 hover:border-blue-500/50 hover:bg-slate-800/70 transition ${
        isDragging ? 'opacity-50' : ''
      }`}
    >
      <div
        {...listeners}
        {...attributes}
        className="min-w-0 flex-1 cursor-grab active:cursor-grabbing"
        title={manifest.description}
      >
        <div className="text-xs font-medium text-slate-200 truncate">{manifest.name}</div>
        <div className="text-[10px] text-slate-500 truncate">{manifest.id}</div>
      </div>
      <button
        type="button"
        data-testid={`add-tpl-${manifest.id}`}
        aria-label={`Add ${manifest.name}`}
        onClick={() => onAdd(manifest.id)}
        title={`Tap to add ${manifest.name}`}
        className="p-1.5 rounded-md bg-slate-800 hover:bg-blue-600 text-slate-300 hover:text-white shrink-0"
      >
        <Plus size={13} aria-hidden="true" />
      </button>
    </div>
  );
};

export const LeftSidebar: React.FC<{ onAfterAdd?: () => void }> = ({ onAfterAdd }) => {
  const {
    history,
    selectedPageId,
    selectedComponentId,
    dispatchCommands,
    selectPage,
    selectComponent,
    addAsset,
    removeAsset,
    notify,
  } = useStudioStore();

  const project = history.present;
  const currentPage = project.pages.find((p) => p.id === selectedPageId) ?? project.pages[0];

  const [tab, setTab] = useState<'templates' | 'pages' | 'tree' | 'assets'>('templates');
  const [search, setSearch] = useState('');
  const [openCategories, setOpenCategories] = useState<Record<string, boolean>>({
    Ecommerce: true,
    Layout: true,
    UI: true,
    Business: true,
  });
  const [newPageName, setNewPageName] = useState('');

  const allManifests = useMemo(
    () => defaultRegistry.listManifests().filter((m) => m.category !== 'CompleteProject'),
    [],
  );

  const filteredByCat = useMemo(() => {
    const q = search.trim().toLowerCase();
    const map: Record<string, TemplateManifest[]> = {};
    for (const cat of CATEGORIES) map[cat] = [];
    for (const m of allManifests) {
      if (
        q &&
        !m.name.toLowerCase().includes(q) &&
        !m.id.toLowerCase().includes(q) &&
        !m.description.toLowerCase().includes(q)
      ) {
        continue;
      }
      if (map[m.category]) map[m.category].push(m);
    }
    return map;
  }, [allManifests, search]);

  const handleAddTemplate = (templateId: string) => {
    const selectedComp = selectedComponentId ? currentPage?.components[selectedComponentId] : null;
    const selectedIsContainer = selectedComp
      ? Boolean(defaultRegistry.getManifest(selectedComp.templateId)?.isContainer)
      : false;

    dispatchCommands([
      {
        operation: 'ADD_TEMPLATE',
        templateId,
        page: currentPage.id,
        parentId: selectedIsContainer ? selectedComp!.id : null,
      },
    ]);
    onAfterAdd?.();
  };

  const handleAssetUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
      notify('Only PNG, JPEG, WEBP, or GIF images are allowed.', 'error');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      notify('Image size must be <= 2 MB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        addAsset({
          id: `asset_${Date.now().toString(36)}`,
          name: file.name,
          mimeType: file.type as any,
          dataUrl: reader.result,
          sizeBytes: file.size,
          createdAt: new Date().toISOString(),
        });
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const renderTreeNodes = (ids: string[], depth = 0): React.ReactNode => {
    return ids.map((id) => {
      const comp = currentPage?.components[id];
      if (!comp) return null;
      const manifest = defaultRegistry.getManifest(comp.templateId);
      const isSelected = selectedComponentId === id;
      return (
        <div key={id} className="flex flex-col">
          <div
            style={{ paddingLeft: `${8 + depth * 12}px` }}
            className={`flex items-center justify-between gap-1 py-1.5 pr-2 rounded-lg text-xs cursor-pointer ${
              isSelected ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-slate-800'
            }`}
            onClick={() => selectComponent(id)}
          >
            <div className="truncate">
              <span className="font-medium">{manifest?.name || comp.templateId}</span>
              <span className="ml-1.5 opacity-60 text-[10px]">#{comp.id}</span>
            </div>
            <button
              type="button"
              aria-label={`Remove ${manifest?.name || comp.templateId}`}
              onClick={(ev) => {
                ev.stopPropagation();
                dispatchCommands([{ operation: 'REMOVE_TEMPLATE', componentId: id }]);
              }}
              className="opacity-70 hover:opacity-100 p-0.5"
              title="Remove"
            >
              <Trash2 size={12} aria-hidden="true" />
            </button>
          </div>
          {comp.childIds.length > 0 && renderTreeNodes(comp.childIds, depth + 1)}
        </div>
      );
    });
  };

  return (
    <aside className="w-full md:w-72 bg-slate-900 border-r border-slate-800 flex flex-col h-full shrink-0">
      <div className="grid grid-cols-4 border-b border-slate-800 text-[11px] font-medium">
        {[
          { id: 'templates', label: 'Blocks', icon: <Layers size={13} /> },
          { id: 'pages', label: 'Pages', icon: <FileText size={13} /> },
          { id: 'tree', label: 'Tree', icon: <Layers size={13} /> },
          { id: 'assets', label: 'Assets', icon: <ImageIcon size={13} /> },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            data-testid={`sidebar-tab-${t.id}`}
            onClick={() => setTab(t.id as any)}
            className={`py-2.5 flex flex-col items-center gap-0.5 border-b-2 transition ${
              tab === t.id
                ? 'border-blue-500 text-blue-400 bg-slate-800/40'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-3">
        {tab === 'templates' && (
          <>
            <div className="flex items-center gap-2 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5">
              <Search size={14} className="text-slate-500" />
              <input
                data-testid="template-search-input"
                type="text"
                placeholder={`Search ${allManifests.length} templates...`}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="bg-transparent text-xs text-slate-100 outline-none w-full"
              />
            </div>

            {CATEGORIES.map((cat) => {
              const items = filteredByCat[cat] || [];
              if (items.length === 0) return null;
              const isOpen = search.trim().length > 0 || Boolean(openCategories[cat]);
              return (
                <div key={cat} className="flex flex-col gap-1.5">
                  <button
                    type="button"
                    onClick={() => setOpenCategories((p) => ({ ...p, [cat]: !p[cat] }))}
                    className="flex items-center justify-between text-xs font-semibold text-slate-300 py-1 hover:text-white"
                  >
                    <span>
                      {cat} ({items.length})
                    </span>
                    {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </button>
                  {isOpen && (
                    <div className="flex flex-col gap-1.5">
                      {items.map((m) => (
                        <DraggableTemplateItem
                          key={m.id}
                          manifest={m}
                          onAdd={handleAddTemplate}
                        />
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </>
        )}

        {tab === 'pages' && (
          <div className="flex flex-col gap-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newPageName.trim()) return;
                dispatchCommands([{ operation: 'ADD_PAGE', name: newPageName.trim() }]);
                setNewPageName('');
              }}
              className="flex gap-1.5"
            >
              <input
                data-testid="add-page-input"
                type="text"
                placeholder="New page name..."
                value={newPageName}
                onChange={(e) => setNewPageName(e.target.value)}
                className="flex-1 px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-white"
              />
              <button
                type="submit"
                data-testid="add-page-btn"
                className="px-2.5 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium"
              >
                Add
              </button>
            </form>

            <div className="flex flex-col gap-1.5">
              {project.pages.map((p) => {
                const active = p.id === currentPage.id;
                return (
                  <div
                    key={p.id}
                    className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-xs cursor-pointer ${
                      active
                        ? 'bg-blue-600/20 border-blue-500 text-white'
                        : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                    onClick={() => selectPage(p.id)}
                  >
                    <span className="font-medium truncate">{p.name}</span>
                    {project.pages.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Remove page ${p.name}`}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          dispatchCommands([{ operation: 'REMOVE_PAGE', page: p.id }]);
                        }}
                        className="text-slate-400 hover:text-red-400"
                        title="Remove page"
                      >
                        <Trash2 size={13} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'tree' && (
          <div className="flex flex-col gap-1">
            <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1">
              {currentPage?.name} Outline
            </div>
            {currentPage && currentPage.rootComponentIds.length > 0 ? (
              renderTreeNodes(currentPage.rootComponentIds)
            ) : (
              <div className="text-xs text-slate-500 py-4 text-center">
                No components on this page yet.
              </div>
            )}
          </div>
        )}

        {tab === 'assets' && (
          <div className="flex flex-col gap-3">
            <label className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-center text-slate-200 cursor-pointer">
              Upload Image Asset (PNG/JPG/WEBP)
              <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={handleAssetUpload} className="hidden" />
            </label>
            {project.assets.length === 0 ? (
              <div className="text-xs text-slate-500 text-center py-4">No assets uploaded yet.</div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {project.assets.map((a) => (
                  <div key={a.id} className="border border-slate-800 rounded-lg p-1.5 bg-slate-950 flex flex-col gap-1">
                    <img src={a.dataUrl} alt={a.name} className="w-full h-20 object-cover rounded" />
                    <div className="text-[10px] text-slate-300 truncate" title={a.id}>
                      {a.id}
                    </div>
                    <button
                      type="button"
                      onClick={() => removeAsset(a.id)}
                      className="text-[10px] text-red-400 hover:underline text-left"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
};
