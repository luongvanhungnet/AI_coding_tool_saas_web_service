import React, { useId, useState } from 'react';
import { MAX_AUDIT_ATTEMPTS, MAX_AUDIT_GOAL_LENGTH, type AuditVerification, type ProjectAuditInput } from '@templateforge/core';
import { useStudioStore } from '../store/useStudioStore';

function Verification({ result }: { result: AuditVerification }) {
  return (
    <div className="space-y-1">
      <p className="font-medium capitalize">{result.status}</p>
      {result.checks.length > 0 && (
        <ul className="list-disc pl-4 text-slate-300">
          {result.checks.map(check => <li key={check}>{check}</li>)}
        </ul>
      )}
      {result.error && <p className="whitespace-pre-wrap break-words text-red-300">{result.error}</p>}
    </div>
  );
}

export function ProjectAuditPanel() {
  const goalId = useId();
  const [goal, setGoal] = useState('');
  const trimmedGoal = goal.trim();
  const goalTooLong = trimmedGoal.length > MAX_AUDIT_GOAL_LENGTH;
  const [scenario, setScenario] = useState<ProjectAuditInput['scenario']>('web');
  const [expectedText, setExpectedText] = useState('');
  const project = useStudioStore(state => state.history.present);
  const session = useStudioStore(state => state.auditSession);
  const runProjectAudit = useStudioStore(state => state.runProjectAudit);
  const applyVerifiedAudit = useStudioStore(state => state.applyVerifiedAudit);
  const running = session?.status === 'running';
  const report = session?.status === 'complete' && session.base.id === project.id ? session.report : null;
  const applied = session?.status === 'complete' && session.applied;
  const stale = session?.base !== project;
  const fieldClass = 'w-full rounded-md border border-slate-700 bg-slate-900 px-2 py-1.5 text-slate-100';

  return (
    <details className="rounded-xl border border-slate-800 bg-slate-950 p-3 text-xs text-slate-200">
      <summary className="cursor-pointer font-semibold text-white">Project audit</summary>
      <form
        className="mt-3 space-y-2.5"
        onSubmit={event => {
          event.preventDefault();
          if (trimmedGoal && !goalTooLong) void runProjectAudit({ goal: trimmedGoal, scenario, expectedText: expectedText.trim() || undefined });
        }}
      >
        <div className="space-y-1">
          <label htmlFor={goalId} className="block">Project goal</label>
          <textarea
            id={goalId}
            required
            rows={7}
            value={goal}
            onChange={event => setGoal(event.target.value)}
            aria-describedby={goalId + '-length'}
            aria-invalid={goalTooLong}
            className={fieldClass + ' block min-h-24 max-h-[55vh] resize-y'}
            placeholder="Describe what the project should do, or paste your specification."
            disabled={running}
          />
          <p id={goalId + '-length'} className={goalTooLong ? 'text-red-300' : 'text-slate-400'}>
            {trimmedGoal.length.toLocaleString()} / {MAX_AUDIT_GOAL_LENGTH.toLocaleString()} characters
          </p>
          {goalTooLong && <p role="alert" className="text-red-300">Shorten the specification to run the audit.</p>}
        </div>
        <label className="block space-y-1">
          <span>Test scenario</span>
          <select value={scenario} onChange={event => setScenario(event.target.value === 'cod' ? 'cod' : 'web')}
            className={fieldClass} disabled={running}>
            <option value="web">Standalone web preview</option>
            <option value="cod">Standalone web + COD checkout</option>
          </select>
        </label>
        <label className="block space-y-1">
          <span>Expected text on the opening page</span>
          <input maxLength={200} value={expectedText} onChange={event => setExpectedText(event.target.value)}
            className={fieldClass} placeholder="Optional exact text" disabled={running} />
        </label>
        <button type="submit" disabled={running || !trimmedGoal || goalTooLong}
          className="w-full rounded-md bg-violet-600 px-2 py-2 font-semibold text-white hover:bg-violet-500 disabled:opacity-40">
          Check &amp; repair
        </button>
        {running && (
          <p role="status" className="text-violet-200">
            Checking {session.base.name} and testing up to {MAX_AUDIT_ATTEMPTS} repair attempts…
          </p>
        )}
      </form>
      {session?.status === 'error' && session.base.id === project.id && (
        <p role="alert" className="mt-3 break-words text-red-300">{session.message}</p>
      )}
      {report && (
        <div data-testid="project-audit-report" className="mt-3 space-y-3 border-t border-slate-800 pt-3">
          {report.status === 'verified'
            ? <p role="status" className="font-semibold text-emerald-300">Selected checks passed.</p>
            : <p role="alert" className="font-semibold text-red-300">{report.error}</p>}
          {stale && !applied && (
            <p className="text-amber-300">The project changed during or after this audit. Run it again to verify the current version.</p>
          )}
          <details>
            <summary className="cursor-pointer font-medium">Project inventory</summary>
            <ul className="mt-1 list-disc break-words pl-4 text-slate-300">
              {report.inventory.pages.map((page, index) => (
                <li key={index}>{page.name} ({page.templates.length ? page.templates.join(', ') : 'empty'})</li>
              ))}
            </ul>
            {report.inventory.collections.length > 0 && <p>Collections · {report.inventory.collections.join(', ')}</p>}
            {report.inventory.features.length > 0 && <p>Features · {report.inventory.features.join(', ')}</p>}
          </details>
          {report.baseline && (
            <details>
              <summary className="cursor-pointer font-medium">Before changes · {report.baseline.status}</summary>
              <Verification result={report.baseline} />
            </details>
          )}
          {report.attempts.map(attempt => (
            <section key={attempt.number} className="space-y-1 rounded-md border border-slate-800 p-2">
              <h3 className="font-semibold">Attempt {attempt.number} of {MAX_AUDIT_ATTEMPTS}</h3>
              {attempt.assessment && <p className="break-words">{attempt.assessment}</p>}
              {attempt.missing.length > 0 && (
                <>
                  <h4 className="font-medium text-amber-300">Remaining gaps</h4>
                  <ul className="list-disc break-words pl-4">
                    {attempt.missing.map((gap, index) => <li key={index}>{gap}</li>)}
                  </ul>
                </>
              )}
              {attempt.changes.length > 0 && (
                <ul className="list-disc break-words pl-4 text-slate-300">
                  {attempt.changes.map((change, index) => <li key={index}>{change}</li>)}
                </ul>
              )}
              {attempt.error && <p className="break-words text-red-300">{attempt.error}</p>}
              {attempt.verification && <Verification result={attempt.verification} />}
            </section>
          ))}
          {report.status === 'verified' && report.candidate && (
            applied ? <p className="text-emerald-300">Tested changes applied.</p> : (
              <button type="button" disabled={stale} onClick={() => void applyVerifiedAudit()}
                className="w-full rounded-md bg-emerald-700 px-2 py-2 font-semibold text-white hover:bg-emerald-600 disabled:opacity-40">
                Apply tested changes
              </button>
            )
          )}
        </div>
      )}
    </details>
  );
}
