import React, { useEffect, useRef, useState } from 'react';
import {
  Code2,
  Database,
  Download,
  Eye,
  FolderOpen,
  History,
  Laptop,
  Layout,
  Plus,
  Redo2,
  Rocket,
  Save,
  Settings,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Tablet,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import { COMPLETE_PROJECT_TEMPLATES } from '@templateforge/templates';
import {
  exportCommandTxt,
  exportProjectJson,
  generateFullStackZip,
  generateSourceZip,
} from '@templateforge/generator';
import { slugify } from '@templateforge/core';
import { EditorMode, useStudioStore, ViewportSize } from '../store/useStudioStore';
import { downloadBytes, downloadTextFile } from '../utils/download';

export const TopToolbar: React.FC = () => {
  const {
    projects,
    history,
    snapshots,
    editorMode,
    viewport,
    aiPanelOpen,
    mobileSheet,
    dirty,
    createProject,
    openProject,
    renameProject,
    duplicateCurrentProject,
    deleteCurrentProject,
    saveNow,
    restoreSnapshot,
    importProjectJson,
    undo,
    redo,
    dispatchCommands,
    setEditorMode,
    setViewport,
    setAiPanelOpen,
    setMobileSheet,
    notify,
  } = useStudioStore();

  const project = history.present;
  const importInputRef = useRef<HTMLInputElement>(null);
  const newProjectBtnRef = useRef<HTMLButtonElement>(null);
  const exportMenuBtnRef = useRef<HTMLButtonElement>(null);
  const settingsBtnRef = useRef<HTMLButtonElement>(null);
  const newModalRef = useRef<HTMLDivElement>(null);
  const settingsModalRef = useRef<HTMLDivElement>(null);
  const prevNewModalOpenRef = useRef(false);
  const prevSettingsOpenRef = useRef(false);

  const [newModalOpen, setNewModalOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [selectedStarter, setSelectedStarter] = useState<string>('project.expense_manager');
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    if (newModalOpen && !prevNewModalOpenRef.current) {
      newModalRef.current?.focus();
    } else if (!newModalOpen && prevNewModalOpenRef.current) {
      newProjectBtnRef.current?.focus();
    }
    prevNewModalOpenRef.current = newModalOpen;
  }, [newModalOpen]);

  useEffect(() => {
    if (settingsOpen && !prevSettingsOpenRef.current) {
      settingsModalRef.current?.focus();
    } else if (!settingsOpen && prevSettingsOpenRef.current) {
      settingsBtnRef.current?.focus();
    }
    prevSettingsOpenRef.current = settingsOpen;
  }, [settingsOpen]);

  useEffect(() => {
    if (!newModalOpen && !settingsOpen && !exportMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (newModalOpen) {
        event.preventDefault();
        setNewModalOpen(false);
      } else if (settingsOpen) {
        event.preventDefault();
        setSettingsOpen(false);
      } else if (exportMenuOpen) {
        event.preventDefault();
        setExportMenuOpen(false);
        exportMenuBtnRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [newModalOpen, settingsOpen, exportMenuOpen]);

  const handleToggleAi = () => {
    const isDesktop =
      typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true;
    if (isDesktop) {
      setAiPanelOpen(!aiPanelOpen);
    } else {
      setMobileSheet(mobileSheet === 'ai' ? 'none' : 'ai');
    }
  };

  const modes: Array<{ id: EditorMode; label: string; icon: React.ReactNode }> = [
    { id: 'design', label: 'Design', icon: <Layout size={15} /> },
    { id: 'preview', label: 'Preview', icon: <Eye size={15} /> },
    { id: 'store-admin', label: 'Store Management', icon: <ShoppingBag size={15} /> },
    { id: 'commands', label: 'Commands', icon: <Code2 size={15} /> },
    { id: 'data', label: 'Data', icon: <Database size={15} /> },
    { id: 'publish', label: 'Publish', icon: <Rocket size={15} /> },
  ];

  const viewports: Array<{ id: ViewportSize; icon: React.ReactNode; label: string }> = [
    { id: 'desktop', icon: <Laptop size={14} />, label: 'Desktop' },
    { id: 'tablet', icon: <Tablet size={14} />, label: 'Tablet' },
    { id: 'mobile', icon: <Smartphone size={14} />, label: 'Mobile' },
  ];

  const handleExportSourceZip = async () => {
    setExportMenuOpen(false);
    const bytes = await generateSourceZip(project);
    downloadBytes(`${slugify(project.name)}-source.zip`, bytes);
    notify('Exported standalone source-code ZIP.', 'success');
  };

  const handleExportFullStackZip = async () => {
    setExportMenuOpen(false);
    const bytes = await generateFullStackZip(project);
    downloadBytes(`${slugify(project.name)}-fullstack.zip`, bytes);
    notify('Exported full-stack project ZIP.', 'success');
  };

  const handleExportJson = () => {
    setExportMenuOpen(false);
    downloadTextFile(`${slugify(project.name)}.project.json`, exportProjectJson(project), 'application/json');
    notify('Exported portable project JSON.', 'success');
  };

  const handleExportTxt = () => {
    setExportMenuOpen(false);
    downloadTextFile(`${slugify(project.name)}.commands.txt`, exportCommandTxt(project));
    notify('Exported readable command script TXT.', 'success');
  };

  return (
    <>
      <header className="bg-slate-900 border-b border-slate-800 px-3 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
        {/* Left: Brand + Project Switcher + Name */}
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5 pr-2 border-r border-slate-800">
            <div className="w-7 h-7 rounded-lg bg-blue-600 flex items-center justify-center text-white font-bold text-xs">
              TF
            </div>
            <span className="font-semibold text-sm hidden xl:inline text-slate-100">
              TemplateForge
            </span>
          </div>

          <button
            type="button"
            data-testid="ai-toggle-btn"
            aria-label="Build with DeepSeek"
            aria-expanded={aiPanelOpen || mobileSheet === 'ai'}
            onClick={handleToggleAi}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition ${
              aiPanelOpen || mobileSheet === 'ai'
                ? 'bg-violet-600 text-white'
                : 'bg-violet-700 hover:bg-violet-600 text-white'
            }`}
          >
            <Sparkles size={14} aria-hidden="true" />
            <span className="hidden sm:inline">Build with DeepSeek</span>
          </button>

          <select
            aria-label="Switch Project"
            data-testid="project-switcher"
            value={project.id}
            onChange={(e) => void openProject(e.target.value)}
            className="bg-slate-800 border border-slate-700 text-slate-100 text-xs rounded-lg px-2 py-1.5 max-w-[160px]"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <input
            aria-label="Project Name"
            data-testid="project-name-input"
            type="text"
            value={project.name}
            onChange={(e) => renameProject(e.target.value)}
            className="hidden md:block bg-slate-950/60 border border-slate-800 focus:border-blue-500 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-100 w-40 outline-none"
          />

          <button
            ref={newProjectBtnRef}
            type="button"
            data-testid="new-project-btn"
            aria-label="New Project"
            onClick={() => {
              setNewName('');
              setNewModalOpen(true);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200"
            title="New Project"
          >
            <Plus size={14} aria-hidden="true" />
            <span className="hidden sm:inline">New</span>
          </button>
        </div>

        {/* Center: Mode Tabs + Viewport */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center bg-slate-950 p-0.5 rounded-lg border border-slate-800">
            {modes.map((m) => (
              <button
                key={m.id}
                type="button"
                data-testid={`mode-${m.id}`}
                aria-label={m.label}
                aria-pressed={editorMode === m.id}
                onClick={() => setEditorMode(m.id)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition ${
                  editorMode === m.id
                    ? 'bg-blue-600 text-white shadow'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {m.icon}
                <span className="hidden sm:inline">{m.label}</span>
              </button>
            ))}
          </div>

          {(editorMode === 'design' || editorMode === 'preview') && (
            <div className="hidden lg:flex items-center bg-slate-950 p-0.5 rounded-lg border border-slate-800">
              {viewports.map((vp) => (
                <button
                  key={vp.id}
                  type="button"
                  data-testid={`viewport-${vp.id}`}
                  aria-label={`${vp.label} viewport`}
                  aria-pressed={viewport === vp.id}
                  onClick={() => setViewport(vp.id)}
                  title={vp.label}
                  className={`p-1.5 rounded-md transition ${
                    viewport === vp.id
                      ? 'bg-slate-800 text-blue-400'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {vp.icon}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right: Save, Undo/Redo, Import, Export, Android, Settings, AI */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="undo-btn"
            aria-label="Undo"
            disabled={history.past.length === 0}
            onClick={undo}
            title="Undo"
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-35 text-slate-200"
          >
            <Undo2 size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            data-testid="redo-btn"
            aria-label="Redo"
            disabled={history.future.length === 0}
            onClick={redo}
            title="Redo"
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-35 text-slate-200"
          >
            <Redo2 size={15} aria-hidden="true" />
          </button>

          <button
            type="button"
            data-testid="save-btn"
            aria-label={dirty ? 'Save snapshot (unsaved changes)' : 'Save snapshot'}
            onClick={() => void saveNow(`Manual save ${new Date().toLocaleTimeString()}`)}
            title="Save snapshot"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200"
          >
            <Save size={14} aria-hidden="true" />
            <span className="hidden xl:inline">{dirty ? 'Save*' : 'Saved'}</span>
          </button>

          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              await importProjectJson(await f.text());
              e.target.value = '';
            }}
          />
          <button
            type="button"
            data-testid="import-btn"
            aria-label="Import Project JSON"
            onClick={() => importInputRef.current?.click()}
            title="Import Project JSON"
            className="hidden sm:inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200"
          >
            <Upload size={14} aria-hidden="true" />
            <span className="hidden xl:inline">Import</span>
          </button>

          <div className="relative">
            <button
              ref={exportMenuBtnRef}
              type="button"
              data-testid="export-menu-btn"
              aria-label="Export"
              aria-haspopup="menu"
              aria-expanded={exportMenuOpen}
              onClick={() => setExportMenuOpen((o) => !o)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white"
            >
              <Download size={14} aria-hidden="true" />
              <span className="hidden sm:inline">Export</span>
            </button>
            {exportMenuOpen && (
              <div
                role="menu"
                aria-label="Export options"
                className="absolute right-0 mt-1.5 w-52 rounded-xl bg-slate-900 border border-slate-700 shadow-2xl py-1.5 z-50 text-xs"
              >
                <button
                  type="button"
                  role="menuitem"
                  data-testid="export-source-zip"
                  onClick={() => void handleExportSourceZip()}
                  className="w-full text-left px-3 py-2 hover:bg-slate-800 text-slate-100"
                >
                  Source Code ZIP (React + Vite)
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="export-fullstack-zip"
                  onClick={() => void handleExportFullStackZip()}
                  className="w-full text-left px-3 py-2 hover:bg-slate-800 text-slate-100"
                >
                  Full-Stack ZIP (Web + SQLite API)
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="export-project-json"
                  onClick={handleExportJson}
                  className="w-full text-left px-3 py-2 hover:bg-slate-800 text-slate-100"
                >
                  Project Schema JSON
                </button>
                <button
                  type="button"
                  role="menuitem"
                  data-testid="export-commands-txt"
                  onClick={handleExportTxt}
                  className="w-full text-left px-3 py-2 hover:bg-slate-800 text-slate-100"
                >
                  Human-Readable Commands TXT
                </button>
                <div className="my-1 border-t border-slate-800" />
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportMenuOpen(false);
                    setEditorMode('publish');
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-slate-800 text-blue-400 font-medium"
                >
                  Build Android APK / AAB →
                </button>
              </div>
            )}
          </div>

          <button
            ref={settingsBtnRef}
            type="button"
            data-testid="settings-btn"
            aria-label="Project Settings & Version History"
            onClick={() => setSettingsOpen(true)}
            title="Project Settings & Version History"
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
          >
            <Settings size={15} aria-hidden="true" />
          </button>


        </div>
      </header>

      {/* New Project Modal */}
      {newModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div
            ref={newModalRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-project-modal-title"
            tabIndex={-1}
            className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-2xl p-5 shadow-2xl flex flex-col gap-4 outline-none"
          >
            <div className="flex items-center justify-between">
              <h2 id="new-project-modal-title" className="text-base font-bold text-white">
                Create New Project
              </h2>
              <button
                type="button"
                aria-label="Close Create New Project dialog"
                onClick={() => setNewModalOpen(false)}
                className="text-slate-400 hover:text-white text-sm"
              >
                ✕
              </button>
            </div>
            <label className="flex flex-col gap-1 text-xs">
              <span className="text-slate-400 font-medium">Project Name</span>
              <input
                data-testid="new-project-name-input"
                type="text"
                placeholder="e.g. Company Expense Tracker"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-white outline-none focus:border-blue-500"
              />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-72 overflow-y-auto pr-1">
              <button
                type="button"
                data-testid="starter-blank"
                onClick={() => setSelectedStarter('blank')}
                className={`text-left p-3 rounded-xl border transition ${
                  selectedStarter === 'blank'
                    ? 'border-blue-500 bg-blue-500/10'
                    : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                }`}
              >
                <div className="font-semibold text-sm text-white flex items-center gap-2">
                  <FolderOpen size={15} /> Blank Application
                </div>
                <div className="text-xs text-slate-400 mt-1">
                  Start with an empty single-page project and assemble your own templates.
                </div>
              </button>
              {COMPLETE_PROJECT_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  data-testid={`starter-${tpl.id}`}
                  onClick={() => setSelectedStarter(tpl.id)}
                  className={`text-left p-3 rounded-xl border transition ${
                    selectedStarter === tpl.id
                      ? 'border-blue-500 bg-blue-500/10'
                      : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                  }`}
                >
                  <div className="font-semibold text-sm text-white">{tpl.name}</div>
                  <div className="text-xs text-slate-400 mt-1">{tpl.description}</div>
                </button>
              ))}
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setNewModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-700 text-xs text-slate-300"
              >
                Cancel
              </button>
              <button
                type="button"
                data-testid="confirm-create-project"
                onClick={async () => {
                  await createProject(selectedStarter, newName || undefined);
                  setNewModalOpen(false);
                }}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white"
              >
                Create Project
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Project Settings & Version History Modal */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <div
            ref={settingsModalRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="project-settings-modal-title"
            tabIndex={-1}
            className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-2xl p-5 shadow-2xl flex flex-col gap-4 max-h-[85vh] overflow-y-auto outline-none"
          >
            <div className="flex items-center justify-between">
              <h2 id="project-settings-modal-title" className="text-base font-bold text-white">
                Project Settings & History
              </h2>
              <button
                type="button"
                aria-label="Close Project Settings dialog"
                onClick={() => setSettingsOpen(false)}
                className="text-slate-400 hover:text-white text-sm"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Theme Mode</span>
                <select
                  value={project.theme.mode}
                  onChange={(e) =>
                    dispatchCommands([
                      { operation: 'SET_THEME', mode: e.target.value as 'light' | 'dark' },
                    ])
                  }
                  className="px-2.5 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white"
                >
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Primary Color</span>
                <input
                  type="color"
                  value={project.theme.primaryColor}
                  onChange={(e) =>
                    dispatchCommands([{ operation: 'SET_THEME', primaryColor: e.target.value }])
                  }
                  className="w-full h-9 rounded-lg bg-slate-950 border border-slate-700 cursor-pointer"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-slate-400">Currency</span>
                <select
                  value={project.theme.currency}
                  onChange={(e) =>
                    dispatchCommands([{ operation: 'SET_THEME', currency: e.target.value }])
                  }
                  className="px-2.5 py-2 rounded-lg bg-slate-950 border border-slate-700 text-white"
                >
                  {['USD', 'VND', 'EUR', 'GBP', 'JPY', 'SGD'].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={async () => {
                  await duplicateCurrentProject();
                  setSettingsOpen(false);
                }}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200"
              >
                Duplicate Project
              </button>
              <button
                type="button"
                onClick={async () => {
                  await deleteCurrentProject();
                  setSettingsOpen(false);
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-600/20 hover:bg-red-600/30 text-xs text-red-400"
              >
                <Trash2 size={13} /> Delete Project
              </button>
            </div>

            <div className="border-t border-slate-800 pt-3 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                  <History size={14} /> Version History ({snapshots.length})
                </span>
                <button
                  type="button"
                  onClick={() => void saveNow(`Checkpoint ${new Date().toLocaleTimeString()}`)}
                  className="text-xs text-blue-400 hover:underline"
                >
                  + Create Snapshot
                </button>
              </div>
              <div className="flex flex-col gap-1.5 max-h-48 overflow-y-auto">
                {snapshots.map((snap) => (
                  <div
                    key={snap.id}
                    className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-950 border border-slate-800 text-xs"
                  >
                    <div>
                      <div className="font-medium text-slate-200">{snap.label}</div>
                      <div className="text-[11px] text-slate-500">
                        {new Date(snap.createdAt).toLocaleString()}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void restoreSnapshot(snap.id)}
                      className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-blue-400 font-medium"
                    >
                      Restore
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
