import { useQueryClient } from '@tanstack/react-query';
import React, { useEffect, useId, useRef, useState } from 'react';
import {
  AlertTriangle,
  History,
  Send,
  Settings2,
  Sparkles,
  Wifi,
  X,
} from 'lucide-react';
import { formatCommandMarkdown, MAX_AI_PROMPT_LENGTH, slugify, type Command } from '@templateforge/core';
import { useStudioStore } from '../store/useStudioStore';
import { downloadTextFile } from '../utils/download';
import { ProjectAuditPanel } from './ProjectAuditPanel';

interface AiConfigState {
  hasApiKey: boolean;
  hasEnvFallback: boolean;
  useEnvFallback: boolean;
  activeKeySource: 'user' | 'env' | 'none';
  model: string;
  baseUrl: string;
  enabled: boolean;
  dailyRequestLimit: number;
  requestsToday: number;
  totalTokensUsed: number;
  availableModels: string[];
}

const BUILD_STAGES = [
  { id: 'plan', label: '1. Plan database, backend and frontend' },
  { id: 'database', label: '2. Database sample data' },
  { id: 'backend', label: '3. Backend' },
  { id: 'frontend', label: '4. Frontend' },
] as const;

interface BuildResult {
  stage: typeof BUILD_STAGES[number];
  summary: string;
  unsupported: string[];
  script: string;
  changeCount: number;
}

interface HistoryItem {
  id: string;
  createdAt: string;
  prompt: string;
  model: string;
  totalTokens: number;
  status: string;
  commandCount: number;
  errorMessage: string | null;
}

const QUICK_PROMPTS = [
  'Turn the current store into a bookstore with new sample products',
  'Change the application theme to dark mode',
  'Add a CSV export button to Dashboard',
  'Add a customer review section to Product Details',
];

export const AiAssistantPanel: React.FC<{ onClose?: () => void }> = ({ onClose }) => {
  const { history, dispatchCommands, notify } = useStudioStore();
  const project = history.present;
  const queryClient = useQueryClient();

  const promptLengthId = useId();
  const [instruction, setInstruction] = useState('');
  const instructionLength = instruction.trim().length;
  const instructionTooLong = instructionLength > MAX_AI_PROMPT_LENGTH;
  const [loading, setLoading] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [results, setResults] = useState<BuildResult[]>([]);
  const [activeStage, setActiveStage] = useState<string | null>(null);
  const [config, setConfig] = useState<AiConfigState | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([]);

  // Settings form state (API key input is write-only, never prefilled)
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [modelInput, setModelInput] = useState('deepseek-chat');
  const [baseUrlInput, setBaseUrlInput] = useState('https://api.deepseek.com');
  const [enabledInput, setEnabledInput] = useState(true);
  const [limitInput, setLimitInput] = useState(100);
  const [useEnvInput, setUseEnvInput] = useState(true);
  const [testResult, setTestResult] = useState<string | null>(null);

  const fetchConfigAndHistory = async () => {
    try {
      const [configResult, historyResult] = await Promise.allSettled([
        queryClient.fetchQuery({
          queryKey: ['ai', 'config'],
          queryFn: async ({ signal }) => {
            const response = await fetch('/api/ai/config', { signal });
            if (!response.ok) throw new Error('AI settings unavailable.');
            return await response.json() as AiConfigState;
          },
        }),
        queryClient.fetchQuery({
          queryKey: ['ai', 'history'],
          queryFn: async ({ signal }) => {
            const response = await fetch('/api/ai/history', { signal });
            if (!response.ok) throw new Error('AI history unavailable.');
            return await response.json() as { items: HistoryItem[] };
          },
        }),
      ]);
      if (configResult.status === 'fulfilled') {
        const cfg = configResult.value;
        setConfig(cfg);
        setModelInput(cfg.model);
        setBaseUrlInput(cfg.baseUrl);
        setEnabledInput(cfg.enabled);
        setLimitInput(cfg.dailyRequestLimit);
        setUseEnvInput(cfg.useEnvFallback);
      }
      if (historyResult.status === 'fulfilled') setHistoryItems(historyResult.value.items || []);
    } catch {
      // Backend server optional when editing manually offline
    }
  };

  useEffect(() => {
    void fetchConfigAndHistory();
  }, []);

  const handleGenerate = async (promptText?: string) => {
    const q = (promptText ?? instruction).trim();
    if (!q || q.length > MAX_AI_PROMPT_LENGTH || loading) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setErrorMsg(null);
    setResults([]);
    let current = useStudioStore.getState().history.present;
    let buildPlan = '';
    let startedStore = false;
    let stageLabel: string = BUILD_STAGES[0].label;

    try {
      for (const stage of BUILD_STAGES) {
        if (controller.signal.aborted) throw new DOMException('Build cancelled.', 'AbortError');
        stageLabel = stage.label;
        setActiveStage(stageLabel);
        const response = await fetch('/api/ai/generate', {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ instruction: q, project: current, stage: stage.id, buildPlan }),
        });
        const data = await response.json();
        if (!response.ok || !data.ok) {
          throw new Error(Array.isArray(data.errors) ? data.errors.join('; ') : data.error || 'AI request was rejected.');
        }
        if (useStudioStore.getState().history.present !== current) {
          throw new Error('The active project changed while DeepSeek was working. Earlier completed stages are saved.');
        }

        const commands: Command[] = data.commands ?? [];
        if (stage.id === 'plan') {
          buildPlan = data.summary;
        } else if (commands.length > 0) {
          const result = dispatchCommands(commands);
          if (!result.ok) throw new Error(result.errors.join('; '));
          current = useStudioStore.getState().history.present;
          startedStore ||= commands.some(command => command.operation === 'START_PROJECT');
        }
        setResults(previous => [...previous, {
          stage,
          summary: data.summary,
          unsupported: data.unsupported ?? [],
          script: commands.length ? data.script ?? formatCommandMarkdown((data.readableCommands ?? []).join('\n')) : '',
          changeCount: commands.length,
        }]);
      }
      if (startedStore) useStudioStore.getState().setEditorMode('preview');
      notify('DeepSeek completed all four stages.', 'success');
    } catch (error) {
      if (controller.signal.aborted) setErrorMsg('Build cancelled. Earlier completed stages are saved.');
      else setErrorMsg(stageLabel + '. ' + (error instanceof Error ? error.message : 'The build stopped.'));
    } finally {
      abortRef.current = null;
      setActiveStage(null);
      setLoading(false);
      void fetchConfigAndHistory();
    }
  };

  const handleSaveSettings = async () => {
    setTestResult(null);
    const resp = await fetch('/api/ai/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...(apiKeyInput.trim() ? { apiKey: apiKeyInput.trim() } : {}),
        model: modelInput,
        baseUrl: baseUrlInput,
        enabled: enabledInput,
        dailyRequestLimit: limitInput,
        useEnvFallback: useEnvInput,
      }),
    });
    if (resp.ok) {
      setApiKeyInput('');
      await fetchConfigAndHistory();
      notify('DeepSeek settings saved.', 'success');
    }
  };

  const handleTestConnection = async () => {
    setTestResult('Testing DeepSeek API...');
    const resp = await fetch('/api/ai/test', { method: 'POST' });
    const data = await resp.json();
    setTestResult(`${data.ok ? '✓' : '✕'} ${data.message}${data.latencyMs ? ` (${data.latencyMs}ms)` : ''}`);
  };

  return (
    <aside
      data-testid="ai-assistant-panel"
      className="w-full md:w-80 lg:w-96 bg-slate-900 border-l border-slate-800 flex flex-col h-full shrink-0"
    >
      <div className="px-3.5 py-2.5 border-b border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs font-bold text-white">
          <Sparkles size={15} className="text-violet-400" />
          <span>DeepSeek AI Assistant</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            data-testid="ai-settings-btn"
            aria-label="DeepSeek API Settings & History"
            aria-expanded={settingsOpen}
            onClick={() => setSettingsOpen((s) => !s)}
            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-300"
            title="DeepSeek API Settings & History"
          >
            <Settings2 size={14} aria-hidden="true" />
          </button>
          {onClose && (
            <button
              type="button"
              data-testid="ai-close-btn"
              aria-label="Close AI Assistant"
              onClick={onClose}
              className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400"
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Status bar */}
      <div className="px-3.5 py-1.5 bg-slate-950/70 border-b border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
        <span>
          Key: {config ? config.activeKeySource.toUpperCase() : 'OFFLINE'} · Model:{' '}
          {config?.model || 'deepseek-chat'}
        </span>
        <span>
          {config ? `${config.requestsToday}/${config.dailyRequestLimit} · ${config.totalTokensUsed} tok` : ''}
        </span>
      </div>

      {settingsOpen ? (
        <div className="flex-1 overflow-y-auto p-3.5 flex flex-col gap-3 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-white">DeepSeek Provider Settings</span>
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="text-blue-400 hover:underline"
            >
              Back to Chat
            </button>
          </div>

          <label className="flex items-center justify-between py-1">
            <span className="text-slate-300">Enable AI Assistant</span>
            <input
              type="checkbox"
              checked={enabledInput}
              onChange={(e) => setEnabledInput(e.target.checked)}
              className="w-4 h-4 accent-violet-600"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-400">
              DeepSeek API Key {config?.hasApiKey ? '(Saved securely)' : '(Optional user key)'}
            </span>
            <input
              type="password"
              placeholder="sk-..."
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-white"
            />
          </label>

          {config?.hasApiKey && (
            <button
              type="button"
              onClick={async () => {
                await fetch('/api/ai/config', {
                  method: 'PUT',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ clearApiKey: true }),
                });
                void fetchConfigAndHistory();
              }}
              className="text-left text-[11px] text-red-400 hover:underline"
            >
              Clear saved user API key
            </button>
          )}

          <label className="flex flex-col gap-1">
            <span className="text-slate-400">Model</span>
            <select
              value={modelInput}
              onChange={(e) => setModelInput(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-white"
            >
              <option value="deepseek-chat">deepseek-chat</option>
              <option value="deepseek-reasoner">deepseek-reasoner</option>
            </select>
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-400">Base URL</span>
            <input
              type="text"
              value={baseUrlInput}
              onChange={(e) => setBaseUrlInput(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-white"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-slate-400">Daily Request Limit</span>
            <input
              type="number"
              min={1}
              max={5000}
              value={limitInput}
              onChange={(e) => setLimitInput(Number(e.target.value))}
              className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-white"
            />
          </label>

          <label className="flex items-center justify-between py-1">
            <span className="text-slate-300">Allow server .env fallback key</span>
            <input
              type="checkbox"
              checked={useEnvInput}
              onChange={(e) => setUseEnvInput(e.target.checked)}
              className="w-4 h-4 accent-violet-600"
            />
          </label>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void handleSaveSettings()}
              className="flex-1 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold"
            >
              Save Settings
            </button>
            <button
              type="button"
              onClick={() => void handleTestConnection()}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800"
            >
              <Wifi size={13} /> Test
            </button>
          </div>
          {testResult && (
            <div className="p-2 rounded-lg bg-slate-950 border border-slate-800 text-[11px] text-slate-200">
              {testResult}
            </div>
          )}

          <div className="border-t border-slate-800 pt-2 flex flex-col gap-1.5">
            <div className="font-semibold text-slate-300 flex items-center gap-1.5">
              <History size={13} /> Recent AI Requests ({historyItems.length})
            </div>
            {historyItems.slice(0, 8).map((item) => (
              <div key={item.id} className="p-2 rounded bg-slate-950 border border-slate-800 text-[11px]">
                <div className="text-slate-200 truncate">{item.prompt}</div>
                <div className="text-slate-500">
                  {item.status} · {item.commandCount} cmds · {item.totalTokens} tokens
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto p-3.5 flex flex-col gap-3">
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-300">
              Describe the app you want to build. DeepSeek plans the work, then validates and applies sample data, backend and frontend in order.
            </div>

            <div className="flex flex-wrap gap-1.5">
              {QUICK_PROMPTS.map((qp) => (
                <button
                  key={qp}
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setInstruction(qp);
                    void handleGenerate(qp);
                  }}
                  className="text-left text-[11px] px-2.5 py-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-slate-300 border border-slate-700/60"
                >
                  {qp}
                </button>
              ))}
            </div>

            <ProjectAuditPanel />

            {errorMsg && (
              <div
                data-testid="ai-error-banner"
                className="p-3 rounded-xl bg-red-950/70 border border-red-700 text-xs text-red-200 flex items-start gap-2"
              >
                <AlertTriangle size={15} className="shrink-0 mt-0.5 text-red-400" />
                <div>{errorMsg}</div>
              </div>
            )}

            {activeStage && <p role="status" className="text-xs text-violet-300">{activeStage} is running</p>}
            {results.length > 0 && (
              <div data-testid="ai-preview-card" className="flex flex-col gap-2">
                {results.map(result => (
                  <section key={result.stage.id} className="p-3 rounded-xl bg-violet-950/40 border border-violet-500/60 flex flex-col gap-2 text-xs">
                    <h3 className="font-semibold text-white">{result.stage.label}</h3>
                    <p className="whitespace-pre-wrap text-slate-200">{result.summary}</p>
                    {result.unsupported.length > 0 && <ul className="text-amber-200 list-disc pl-4">
                      {result.unsupported.map((item, index) => <li key={index}>{item}</li>)}
                    </ul>}
                    {result.stage.id !== 'plan' && <p className="text-slate-300">
                      {result.changeCount ? 'Applied ' + result.changeCount + ' commands' : 'No changes needed'}
                    </p>}
                    {result.script && (
                      <details>
                        <summary className="cursor-pointer text-emerald-300">Markdown DSL</summary>
                        <pre className="overflow-x-auto p-2 bg-slate-950">{result.script}</pre>
                        <button
                          type="button"
                          className="mt-2 px-2 py-1.5 rounded-lg border border-slate-700"
                          onClick={() => downloadTextFile(slugify(project.name) + '.' + result.stage.id + '.dsl.md', result.script, 'text/markdown;charset=utf-8')}
                        >
                          Download .md
                        </button>
                      </details>
                    )}
                  </section>
                ))}
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleGenerate();
            }}
            className="shrink-0 space-y-2 border-t border-slate-800 p-3"
          >
            <textarea
              data-testid="ai-prompt-input"
              aria-label="Ask AI to modify templates"
              aria-describedby={promptLengthId}
              aria-invalid={instructionTooLong}
              placeholder="Ask AI to modify templates..."
              rows={4}
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }}
              className="block max-h-[40vh] w-full resize-y rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-violet-500"
            />
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] text-slate-400">
                <p id={promptLengthId} className={instructionTooLong ? 'text-red-300' : undefined}>
                  {instructionLength.toLocaleString()} / {MAX_AI_PROMPT_LENGTH.toLocaleString()} characters
                </p>
                {instructionTooLong
                  ? <p role="alert" className="text-red-300">Shorten the prompt to send it.</p>
                  : <p>Shift+Enter for a new line</p>}
              </div>
              {loading && (
                <button
                  type="button"
                  data-testid="ai-cancel-btn"
                  aria-label="Cancel AI build"
                  onClick={() => abortRef.current?.abort()}
                  className="px-3 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-white"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                data-testid="ai-send-btn"
                aria-label="Send prompt to AI"
                disabled={loading || !instructionLength || instructionTooLong}
                className="px-3 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white"
              >
                <Send size={14} />
              </button>
            </div>
          </form>
        </div>
      )}
    </aside>
  );
};
