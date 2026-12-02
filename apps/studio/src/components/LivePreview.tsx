import { animateCinematicPress, mediaPath } from '@templateforge/core';
import React, { useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { AppRuntimeProvider, defaultRegistry, PageRenderer, useAppRuntime } from '@templateforge/templates';
import { previewNamespace } from '../utils/previewNamespace';
import { useStudioStore } from '../store/useStudioStore';

const PreviewToolbarBridge: React.FC = () => {
  const { resetPreviewData } = useAppRuntime();
  return (
    <button
      type="button"
      data-testid="reset-preview-data-btn"
      onClick={resetPreviewData}
      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 border border-slate-700"
    >
      <RotateCcw size={13} />
      Reset Preview Test Data
    </button>
  );
};

export const LivePreview: React.FC = () => {
  const { history, viewport } = useStudioStore();
  const project = history.present;
  const namespace = useMemo(() => previewNamespace(project), [project.id, project.collections]);
  const [activePageId, setActivePageId] = useState<string>(project.pages[0]?.id || 'page_1');

  const currentPage = project.pages.find((p) => p.id === activePageId) ?? project.pages[0];
  const cinematic = project.presentation === 'cinematic';
  const storefront = cinematic && currentPage.id === project.pages[0].id;
  const frameClass =
    viewport === 'mobile'
      ? 'max-w-[390px]'
      : viewport === 'tablet'
        ? 'max-w-[768px]'
        : 'max-w-5xl';

  return (
    <div className="flex-1 overflow-y-auto bg-slate-950 p-3 sm:p-6 flex flex-col items-center">
      <AppRuntimeProvider
        project={project}
        key={namespace}
        namespace={namespace}
        activePageId={currentPage.id}
        onActivePageChange={setActivePageId}
        isDesignMode={false}
      >
        <div className={`w-full ${frameClass} mb-3 flex flex-wrap items-center justify-between gap-2`}>
          <div className="flex items-center gap-2 text-xs text-emerald-400 font-medium">
            <span
              aria-hidden="true"
              className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse motion-reduce:animate-none"
            />
            Interactive Preview (isolated sandbox storage)
          </div>
          <PreviewToolbarBridge />
        </div>

        <div
          data-testid="live-preview-frame"
          onClickCapture={cinematic ? event => animateCinematicPress(event.target) : undefined}
          style={{
            backgroundColor: project.theme.backgroundColor,
            color: project.theme.textColor,
          }}
          className={`w-full ${frameClass} min-h-[540px] rounded-2xl border border-slate-800 p-4 sm:p-6 shadow-2xl tf-brand-${project.presentation || 'standard'}`}
        >
          {cinematic && (
            <div className="tf-site-backdrop" aria-hidden="true">
              <div className="tf-site-viewport">
                <img src={mediaPath('/', project.demoPack ?? 'workspace', 'jpg')} alt="" />
                <img className="tf-broadcast-middle" src={'/demo-media/' + (project.demoPack ?? 'workspace') + '-scene-1.jpg'} alt="" />
                <img className="tf-broadcast-finale" src={'/demo-media/' + (project.demoPack ?? 'workspace') + '-scene-3.jpg'} alt="" />
              </div>
            </div>
          )}
          <div
            className={storefront ? 'tf-home-surface' : cinematic ? 'tf-inner-surface' : undefined}
            style={cinematic && !storefront ? { backgroundColor: project.theme.backgroundColor, padding: '1rem' } : undefined}
          >
            <PageRenderer page={currentPage} registry={defaultRegistry} />
          </div>
        </div>
      </AppRuntimeProvider>
    </div>
  );
};
