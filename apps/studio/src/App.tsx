import { AUTH_COMPANION_CSS, CINEMATIC_TYPOGRAPHY_CSS, STOREFRONT_PRESENTATION_CSS } from '@templateforge/core';
import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  DndContext,
  DragEndEvent,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { Eye, Layers, Sliders, Sparkles, X } from 'lucide-react';
import { useStudioStore } from './store/useStudioStore';
import { TopToolbar } from './components/TopToolbar';
import { LeftSidebar } from './components/LeftSidebar';
import { DesignCanvas } from './components/DesignCanvas';
import { LivePreview } from './components/LivePreview';
import { RightInspector } from './components/RightInspector';
import { DataManager } from './components/DataManager';

const StoreManagementPanel = lazy(() =>
  import('./components/StoreManagementPanel').then((m) => ({ default: m.StoreManagementPanel })),
);
const CommandEditor = lazy(() =>
  import('./components/CommandEditor').then((m) => ({ default: m.CommandEditor })),
);
const AiAssistantPanel = lazy(() =>
  import('./components/AiAssistantPanel').then((m) => ({ default: m.AiAssistantPanel })),
);
const PublishPanel = lazy(() =>
  import('./components/PublishPanel').then((m) => ({ default: m.PublishPanel })),
);

const PanelLoadingFallback: React.FC<{ label?: string }> = ({ label = 'Loading panel...' }) => (
  <div
    role="status"
    aria-live="polite"
    className="flex-1 flex items-center justify-center bg-slate-950 text-slate-400 text-xs p-6"
  >
    <span>{label}</span>
  </div>
);

export default function App() {
  const {
    history,
    selectedPageId,
    editorMode,
    aiPanelOpen,
    mobileSheet,
    notice,
    init,
    dispatchCommands,
    setEditorMode,
    setAiPanelOpen,
    setMobileSheet,
    clearNotice,
  } = useStudioStore();

  const [mobileViewMode, setMobileViewMode] = useState<'canvas' | 'preview'>('canvas');
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true,
  );

  const aiDialogRef = useRef<HTMLDivElement>(null);
  const aiTriggerRef = useRef<HTMLElement | null>(null);
  const prevDesktopAiOpenRef = useRef(false);

  const mobileSheetDialogRef = useRef<HTMLDivElement>(null);
  const mobileSheetTriggerRef = useRef<HTMLElement | null>(null);
  const prevMobileSheetOpenRef = useRef(false);

  const mobileSheetTitles: Record<Exclude<typeof mobileSheet, 'none'>, string> = {
    templates: 'Blocks & Templates',
    inspector: 'Property Inspector',
    pages: 'Pages',
    ai: 'DeepSeek AI Assistant',
  };

  useEffect(() => {
    void init();
  }, [init]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const isOpen = isDesktop && aiPanelOpen;
    if (isOpen && !prevDesktopAiOpenRef.current) {
      const active = document.activeElement;
      aiTriggerRef.current =
        active instanceof HTMLElement && active !== document.body
          ? active
          : document.querySelector<HTMLElement>('[data-testid="ai-toggle-btn"]');
      aiDialogRef.current?.focus();
    } else if (!isOpen && prevDesktopAiOpenRef.current) {
      const trigger = aiTriggerRef.current;
      aiTriggerRef.current = null;
      if (trigger && trigger.isConnected) {
        trigger.focus();
      } else {
        document.querySelector<HTMLElement>('[data-testid="ai-toggle-btn"]')?.focus();
      }
    }
    prevDesktopAiOpenRef.current = isOpen;
  }, [isDesktop, aiPanelOpen]);

  useEffect(() => {
    if (!isDesktop || !aiPanelOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      setAiPanelOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDesktop, aiPanelOpen, setAiPanelOpen]);

  useEffect(() => {
    const isOpen = !isDesktop && mobileSheet !== 'none';
    if (isOpen && !prevMobileSheetOpenRef.current) {
      const active = document.activeElement;
      const fallbackSelector =
        mobileSheet === 'templates'
          ? '[data-testid="mobile-open-templates"]'
          : mobileSheet === 'inspector'
            ? '[data-testid="mobile-open-inspector"]'
            : '[data-testid="mobile-open-ai"]';
      mobileSheetTriggerRef.current =
        active instanceof HTMLElement && active !== document.body
          ? active
          : document.querySelector<HTMLElement>(fallbackSelector);
      mobileSheetDialogRef.current?.focus();
    } else if (!isOpen && prevMobileSheetOpenRef.current) {
      const trigger = mobileSheetTriggerRef.current;
      mobileSheetTriggerRef.current = null;
      if (trigger && trigger.isConnected) {
        trigger.focus();
      }
    }
    prevMobileSheetOpenRef.current = isOpen;
  }, [isDesktop, mobileSheet]);

  useEffect(() => {
    if (isDesktop || mobileSheet === 'none') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      setMobileSheet('none');
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDesktop, mobileSheet, setMobileSheet]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 8 } }),
  );

  const project = history.present;
  const currentPage = project.pages.find((p) => p.id === selectedPageId) ?? project.pages[0];

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over) return;

    const activeData = active.data.current as
      | { type: 'palette-template'; templateId: string }
      | { type: 'canvas-component'; componentId: string }
      | undefined;

    if (activeData?.type === 'palette-template') {
      dispatchCommands([
        {
          operation: 'ADD_TEMPLATE',
          templateId: activeData.templateId,
          page: currentPage.id,
        },
      ]);
      return;
    }

    if (activeData?.type === 'canvas-component' && active.id !== over.id) {
      const targetIndex = currentPage.rootComponentIds.indexOf(String(over.id));
      if (targetIndex >= 0) {
        dispatchCommands([
          {
            operation: 'MOVE_TEMPLATE',
            componentId: activeData.componentId,
            targetPage: currentPage.id,
            targetParentId: null,
            index: targetIndex,
          },
        ]);
      }
    }
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-slate-950 text-slate-100 overflow-hidden">
      <style>{STOREFRONT_PRESENTATION_CSS + CINEMATIC_TYPOGRAPHY_CSS + AUTH_COMPANION_CSS}</style>
      <TopToolbar />

      {notice && (
        <div
          role="status"
          aria-live="polite"
          data-testid="studio-notice"
          className={`px-4 py-1.5 text-xs font-medium flex items-center justify-between ${
            notice.type === 'error'
              ? 'bg-red-600 text-white'
              : notice.type === 'success'
                ? 'bg-emerald-600 text-white'
                : 'bg-blue-600 text-white'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={clearNotice}
            className="opacity-80 hover:opacity-100"
          >
            ✕
          </button>
        </div>
      )}

      <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
        <main className="flex-1 flex overflow-hidden relative">
          {/* Desktop Left Sidebar */}
          {isDesktop && editorMode === 'design' && (
            <div className="flex h-full">
              <LeftSidebar />
            </div>
          )}

          {/* Center Workspace */}
          {editorMode === 'design' && <DesignCanvas />}
          {editorMode === 'preview' && <LivePreview />}
          {editorMode === 'store-admin' && (
            <Suspense fallback={<PanelLoadingFallback label="Loading Store Management..." />}>
              <StoreManagementPanel />
            </Suspense>
          )}
          {editorMode === 'commands' && (
            <Suspense fallback={<PanelLoadingFallback label="Loading Command Editor..." />}>
              <CommandEditor />
            </Suspense>
          )}
          {editorMode === 'data' && <DataManager />}
          {editorMode === 'publish' && (
            <Suspense fallback={<PanelLoadingFallback label="Loading Publish Panel..." />}>
              <PublishPanel />
            </Suspense>
          )}

          {/* Desktop Right Inspector */}
          {isDesktop && editorMode === 'design' && (
            <div className="flex h-full">
              <RightInspector />
            </div>
          )}

          {/* AI Assistant Panel */}
          {isDesktop && aiPanelOpen && (
            <div
              ref={aiDialogRef}
              role="dialog"
              aria-modal="true"
              aria-label="DeepSeek AI Assistant"
              tabIndex={-1}
              className="flex h-full outline-none"
            >
              <Suspense fallback={<PanelLoadingFallback label="Loading AI Assistant..." />}>
                <AiAssistantPanel onClose={() => setAiPanelOpen(false)} />
              </Suspense>
            </div>
          )}

          {/* Mobile Slide-Up Sheets (< md) */}
          {!isDesktop && mobileSheet !== 'none' && (
            <div className="md:hidden fixed inset-0 z-40 bg-black/60 flex flex-col justify-end">
              <div
                ref={mobileSheetDialogRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="mobile-sheet-title"
                tabIndex={-1}
                className="bg-slate-900 border-t border-slate-700 rounded-t-2xl h-[78vh] flex flex-col overflow-hidden outline-none"
              >
                <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between">
                  <span
                    id="mobile-sheet-title"
                    className="text-xs font-bold uppercase tracking-wider text-slate-300"
                  >
                    {mobileSheetTitles[mobileSheet]}
                  </span>
                  <button
                    type="button"
                    data-testid="close-mobile-sheet"
                    aria-label={`Close ${mobileSheetTitles[mobileSheet]}`}
                    onClick={() => setMobileSheet('none')}
                    className="p-1 rounded-lg text-slate-400 hover:text-white"
                  >
                    <X size={16} />
                  </button>
                </div>
                <div className="flex-1 overflow-hidden flex">
                  {mobileSheet === 'templates' && (
                    <LeftSidebar onAfterAdd={() => setMobileSheet('none')} />
                  )}
                  {mobileSheet === 'inspector' && <RightInspector />}
                  {mobileSheet === 'ai' && (
                    <Suspense fallback={<PanelLoadingFallback label="Loading AI Assistant..." />}>
                      <AiAssistantPanel onClose={() => setMobileSheet('none')} />
                    </Suspense>
                  )}
                </div>
              </div>
            </div>
          )}
        </main>
      </DndContext>

      {/* Mobile Touch Navigation Bar */}
      <nav
        aria-label="Mobile workspace navigation"
        data-testid="mobile-bottom-bar"
        className="md:hidden bg-slate-900 border-t border-slate-800 px-2 py-1.5 grid grid-cols-4 gap-1 shrink-0"
      >
        <button
          type="button"
          data-testid="mobile-open-templates"
          aria-expanded={mobileSheet === 'templates'}
          onClick={() => setMobileSheet(mobileSheet === 'templates' ? 'none' : 'templates')}
          className="flex flex-col items-center gap-0.5 py-1 rounded-lg text-[11px] text-slate-300 hover:bg-slate-800"
        >
          <Layers size={16} />
          <span>Blocks</span>
        </button>
        <button
          type="button"
          data-testid="mobile-open-inspector"
          aria-expanded={mobileSheet === 'inspector'}
          onClick={() => setMobileSheet(mobileSheet === 'inspector' ? 'none' : 'inspector')}
          className="flex flex-col items-center gap-0.5 py-1 rounded-lg text-[11px] text-slate-300 hover:bg-slate-800"
        >
          <Sliders size={16} />
          <span>Props</span>
        </button>
        <button
          type="button"
          data-testid="mobile-toggle-preview"
          onClick={() => {
            setMobileSheet('none');
            const next = mobileViewMode === 'canvas' ? 'preview' : 'canvas';
            setMobileViewMode(next);
            setEditorMode(next === 'preview' ? 'preview' : 'design');
          }}
          className="flex flex-col items-center gap-0.5 py-1 rounded-lg text-[11px] text-slate-300 hover:bg-slate-800"
        >
          <Eye size={16} />
          <span>{editorMode === 'preview' ? 'Design' : 'Preview'}</span>
        </button>
        <button
          type="button"
          data-testid="mobile-open-ai"
          aria-expanded={mobileSheet === 'ai'}
          onClick={() => setMobileSheet(mobileSheet === 'ai' ? 'none' : 'ai')}
          className="flex flex-col items-center gap-0.5 py-1 rounded-lg text-[11px] text-violet-300 hover:bg-slate-800"
        >
          <Sparkles size={16} />
          <span>AI</span>
        </button>
      </nav>
    </div>
  );
}
