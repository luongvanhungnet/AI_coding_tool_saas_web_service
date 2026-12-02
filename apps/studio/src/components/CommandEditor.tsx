import React, { useEffect, useState } from 'react';
import { BookOpen, CheckCircle2, Play, RefreshCw } from 'lucide-react';
import { formatCommandMarkdown, lintCommandScript, projectToCommandText, type LintDiagnostic, type Project } from '@templateforge/core';
import { defaultRegistry } from '@templateforge/templates';
import ecommerceExample from '../../../../examples/ecommerce.dsl.md?raw';
import { useStudioStore } from '../store/useStudioStore';

export function checkCommandScript(text: string, project?: Project) {
  const { errors, warnings } = lintCommandScript(text, defaultRegistry, project);
  const format = ({ line, code, message }: LintDiagnostic) => `Line ${line} [${code}] ${message}`;
  return { errors: errors.map(format), warnings: warnings.map(format) };
}

export const CommandEditor: React.FC = () => {
  const { history, applyCommandScript } = useStudioStore();
  const project = history.present;

  const [text, setText] = useState(() => projectToCommandText(project));
  const [errors, setErrors] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [showRef, setShowRef] = useState(false);

  useEffect(() => {
    setText(projectToCommandText(project));
    setWarnings([]);
  }, [project]);

  const handleApply = () => {
    const result = checkCommandScript(text, project);
    setWarnings(result.warnings);
    setErrors(result.errors.length ? result.errors : applyCommandScript(text).errors);
  };

  return (
    <div className="flex-1 overflow-hidden bg-slate-950 p-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-white">Markdown DSL Editor</h2>
          <p className="text-xs text-slate-400">
            Open a Markdown script or edit commands directly. START replaces the current project when applied.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="cursor-pointer px-3 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300">
            Open .md
            <input
              type="file"
              accept=".md,.txt"
              className="sr-only"
              onChange={async (event) => {
                const input = event.currentTarget;
                const file = input.files?.[0];
                input.value = '';
                if (!file) return;
                try {
                  setText(await file.text());
                  setErrors([]);
                  setWarnings([]);
                } catch {
                  setErrors(['Could not read the script file.']);
                }
              }}
            />
          </label>
          <button
            type="button"
            onClick={() => { setText(ecommerceExample); setErrors([]); setWarnings([]); }}
            className="px-3 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300 hover:bg-slate-800"
          >
            Load ecommerce example
          </button>
          <button
            type="button"
            onClick={() => setShowRef((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300 hover:bg-slate-800"
          >
            <BookOpen size={13} /> Reference
          </button>
          <button
            type="button"
            onClick={() => {
              setText(formatCommandMarkdown(projectToCommandText(project)));
              setErrors([]);
              setWarnings([]);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300 hover:bg-slate-800"
          >
            <RefreshCw size={13} /> Sync from Schema
          </button>
          <button
            type="button"
            data-testid="apply-commands-btn"
            onClick={handleApply}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white"
          >
            <Play size={13} /> Validate & Apply
          </button>
        </div>
      </div>

      {errors.length > 0 && (
        <div className="p-3 rounded-xl bg-red-950/60 border border-red-700 text-xs text-red-200 flex flex-col gap-1">
          <div className="font-semibold">Validation Errors (Project unchanged):</div>
          {errors.map((e, i) => (
            <div key={i}>• {e}</div>
          ))}
        </div>
      )}

      {warnings.length > 0 && (
        <ul aria-label="Validation warnings" className="text-xs text-amber-300">
          {warnings.map((warning, index) => <li key={index}>{warning}</li>)}
        </ul>
      )}

      {showRef && (
        <pre className="p-3 rounded-xl bg-slate-900 border border-slate-800 text-[11px] text-slate-300 overflow-x-auto">
{`CREATE_APP "Expense Manager"
ADD_PAGE "Dashboard"
RENAME_PAGE "Dashboard" TO "Overview"
REMOVE_PAGE "Old Page"
ADD_TEMPLATE "business.summary_card" TO "Dashboard" AS "card_1" WITH {"title":"Total"}
REMOVE_TEMPLATE "card_1"
MOVE_TEMPLATE "card_1" TO "Expenses" INDEX 0
UPDATE_PROPERTY "card_1" title "Monthly Spending"
CONNECT_DATA "card_1" TO "expenses" FIELD "amount" AGG "sum"
CONNECT_ACTION "btn_1" ON "onClick" DO "action.navigate" WITH {"page":"Dashboard"}
SET_THEME "dark"
SET_PRIMARY_COLOR "#2563EB"
SET_CURRENCY "VND"
ENABLE "export.csv"
COLLECTION expenses "Expenses"
FIELD title string REQUIRED`}
        </pre>
      )}

      <div className="flex-1 flex rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
        <div className="w-10 py-3 px-2 bg-slate-950 border-r border-slate-800 text-right font-mono text-[11px] text-slate-600 select-none overflow-hidden">
          {text.split('\n').map((_, idx) => (
            <div key={idx} className="leading-5">
              {idx + 1}
            </div>
          ))}
        </div>
        <textarea
          data-testid="command-script-textarea"
          value={text}
          onChange={(e) => { setText(e.target.value); setErrors([]); setWarnings([]); }}
          spellCheck={false}
          className="flex-1 p-3 bg-transparent text-slate-100 font-mono text-xs leading-5 outline-none resize-none"
        />
      </div>

      <div className="flex items-center gap-2 text-[11px] text-emerald-400">
        <CheckCircle2 size={13} />
        <span>Single source of truth: visual edits and command edits stay in lockstep.</span>
      </div>
    </div>
  );
};
