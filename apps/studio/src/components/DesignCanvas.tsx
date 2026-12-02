import React from 'react';
import { useDroppable } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ArrowDown, ArrowUp, GripVertical, Trash2 } from 'lucide-react';
import type { ComponentInstance } from '@templateforge/core';
import { AppRuntimeProvider, defaultRegistry, PageRenderer } from '@templateforge/templates';
import { useStudioStore } from '../store/useStudioStore';

const SortableComponentFrame: React.FC<{
  instance: ComponentInstance;
  selected: boolean;
  onSelect: () => void;
  onMove: (dir: -1 | 1) => void;
  onDelete: () => void;
  children: React.ReactNode;
}> = ({ instance, selected, onSelect, onMove, onDelete, children }) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: instance.id,
    data: { type: 'canvas-component', componentId: instance.id },
  });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.5 : 1,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      data-testid={`canvas-node-${instance.id}`}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      className={`relative group rounded-xl transition ${
        selected
          ? 'ring-2 ring-blue-500 ring-offset-2 ring-offset-transparent'
          : 'hover:ring-1 hover:ring-blue-400/60'
      }`}
    >
      <div
        className={`absolute -top-3 right-2 z-20 flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-slate-900 text-white text-[10px] shadow border border-slate-700 transition ${
          selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
        }`}
      >
        <span
          {...listeners}
          {...attributes}
          aria-label={`Drag to reorder ${instance.templateId}`}
          className="cursor-grab active:cursor-grabbing p-0.5 text-slate-400 hover:text-white"
          title="Drag to reorder"
        >
          <GripVertical size={12} aria-hidden="true" />
        </span>
        <span className="px-1 font-mono text-blue-300">{instance.templateId}</span>
        <button
          type="button"
          aria-label={`Move ${instance.templateId} up`}
          onClick={(e) => {
            e.stopPropagation();
            onMove(-1);
          }}
          className="p-0.5 hover:text-blue-400"
          title="Move Up"
        >
          <ArrowUp size={12} aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label={`Move ${instance.templateId} down`}
          onClick={(e) => {
            e.stopPropagation();
            onMove(1);
          }}
          className="p-0.5 hover:text-blue-400"
          title="Move Down"
        >
          <ArrowDown size={12} aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label={`Delete ${instance.templateId}`}
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          className="p-0.5 text-red-400 hover:text-red-300"
          title="Delete Component"
        >
          <Trash2 size={12} aria-hidden="true" />
        </button>
      </div>
      {children}
    </div>
  );
};

export const DesignCanvas: React.FC = () => {
  const {
    history,
    selectedPageId,
    selectedComponentId,
    viewport,
    selectPage,
    selectComponent,
    dispatchCommands,
  } = useStudioStore();

  const project = history.present;
  const page = project.pages.find((p) => p.id === selectedPageId) ?? project.pages[0];

  const { setNodeRef, isOver } = useDroppable({
    id: `canvas-drop:${page.id}`,
    data: { type: 'canvas-root', pageId: page.id },
  });

  const frameClass =
    viewport === 'mobile'
      ? 'max-w-[390px]'
      : viewport === 'tablet'
        ? 'max-w-[768px]'
        : 'max-w-5xl';

  const handleMove = (comp: ComponentInstance, dir: -1 | 1) => {
    const siblings = comp.parentId
      ? page.components[comp.parentId]?.childIds || []
      : page.rootComponentIds;
    const idx = siblings.indexOf(comp.id);
    if (idx === -1) return;
    const targetIdx = Math.max(0, Math.min(siblings.length - 1, idx + dir));
    if (targetIdx === idx) return;
    dispatchCommands([
      {
        operation: 'MOVE_TEMPLATE',
        componentId: comp.id,
        targetPage: page.id,
        targetParentId: comp.parentId,
        index: targetIdx,
      },
    ]);
  };

  return (
    <div
      className="flex-1 overflow-y-auto bg-slate-950 p-3 sm:p-6 flex flex-col items-center"
      onClick={() => selectComponent(null)}
    >
      {/* Page bar */}
      <div className={`w-full ${frameClass} mb-3 flex items-center justify-between gap-2 text-xs`}>
        <div className="flex items-center gap-1.5 flex-wrap">
          {project.pages.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                selectPage(p.id);
              }}
              className={`px-2.5 py-1 rounded-lg font-medium transition ${
                p.id === page.id
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-900 text-slate-400 hover:text-slate-200 border border-slate-800'
              }`}
            >
              {p.name}
            </button>
          ))}
        </div>
        <span className="text-[11px] text-slate-500">
          Design Mode · {Object.keys(page.components).length} component(s)
        </span>
      </div>

      {/* Responsive App Canvas */}
      <div
        ref={setNodeRef}
        data-testid="design-canvas-frame"
        style={{
          backgroundColor: project.theme.backgroundColor,
          color: project.theme.textColor,
        }}
        className={`w-full ${frameClass} min-h-[540px] rounded-2xl border-2 p-4 sm:p-6 shadow-2xl transition tf-brand-${project.presentation || 'standard'} ${
          isOver ? 'border-blue-500 ring-4 ring-blue-500/20' : 'border-slate-800'
        }`}
      >
        <AppRuntimeProvider
          project={project}
          namespace={`studio_design_${project.id}`}
          activePageId={page.id}
          onActivePageChange={selectPage}
          isDesignMode
        >
          {page.rootComponentIds.length === 0 ? (
            <div className="h-72 border-2 border-dashed border-slate-400/40 rounded-xl flex flex-col items-center justify-center text-center p-6 opacity-70">
              <div className="text-sm font-semibold">Drag & drop templates here</div>
              <div className="text-xs mt-1">
                Or click + next to any template in the left sidebar (or use AI Assistant).
              </div>
            </div>
          ) : (
            <SortableContext items={page.rootComponentIds} strategy={verticalListSortingStrategy}>
              <PageRenderer
                page={page}
                registry={defaultRegistry}
                renderWrapper={(instance, content) => (
                  <SortableComponentFrame
                    key={instance.id}
                    instance={instance}
                    selected={selectedComponentId === instance.id}
                    onSelect={() => selectComponent(instance.id)}
                    onMove={(dir) => handleMove(instance, dir)}
                    onDelete={() =>
                      dispatchCommands([{ operation: 'REMOVE_TEMPLATE', componentId: instance.id }])
                    }
                  >
                    {content}
                  </SortableComponentFrame>
                )}
              />
            </SortableContext>
          )}
        </AppRuntimeProvider>
      </div>
    </div>
  );
};
