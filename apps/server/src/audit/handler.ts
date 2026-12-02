import { createHash } from 'node:crypto';
import {
  MAX_AUDIT_ATTEMPTS,
  type AuditVerification,
  type Project,
  type ProjectAuditInput,
  type ProjectAuditResult,
  type ProjectAuditSpec,
  type ValidatedAiPlan,
  summarizeProjectDiff,
} from '@templateforge/core';

export type AuditVerifier = (project: Project, input: ProjectAuditInput) => Promise<AuditVerification>;
export type AuditPlanner = (
  project: Project,
  input: ProjectAuditInput,
  feedback: string,
) => Promise<
  | { ok: true; plan: ValidatedAiPlan }
  | { ok: false; error: string; retryable: boolean; assessment?: string; missing?: string[] }
>;

export const DEFAULT_FEEDBACK_BYTE_BUDGET = 16 * 1024;
const bytes = (value: string) => Buffer.byteLength(value, 'utf8');

export function buildFeedback(
  baseline: AuditVerification | undefined,
  attempts: ProjectAuditResult['attempts'],
  budget = DEFAULT_FEEDBACK_BYTE_BUDGET,
): string {
  const full = JSON.stringify({ baseline, previousAttempts: attempts });
  if (bytes(full) <= budget) return full;
  const compact = (attempt: ProjectAuditResult['attempts'][number]) => ({
    number: attempt.number,
    status: attempt.verification?.status ?? (attempt.error ? 'error' : 'unknown'),
    error: attempt.error ?? attempt.verification?.error,
    diff: attempt.diff,
  });
  const clip = (text: string | undefined, max: number) => (text && text.length > max ? text.slice(0, max) + '…' : text);
  const build = (limit: number) => {
    const earlier = attempts.slice(0, -1).map(a => {
      const c = compact(a);
      return { ...c, error: clip(c.error, limit / 4), diff: limit < 200 ? undefined : c.diff };
    });
    const latest = attempts[attempts.length - 1];
    const trim = (v: AuditVerification | undefined) =>
      v && { ...v, checks: v.checks.slice(0, 20).map(c => clip(c, Math.max(limit, 100)) ?? ''), error: clip(v.error, 4000) };
    const latestOut = latest && {
      ...latest,
      assessment: clip(latest.assessment, limit),
      changes: latest.changes.slice(0, 20).map(c => clip(c, Math.max(limit, 100)) ?? ''),
      verification: trim(latest.verification),
    };
    return JSON.stringify({ baseline: trim(baseline), earlierAttempts: earlier, latestAttempt: latestOut });
  };
  for (const limit of [2000, 1000, 400, 150, 0]) {
    const out = build(limit);
    if (bytes(out) <= budget) return out;
  }
  return build(0).slice(0, budget);
}

function fingerprint(project: Project): string {
  const { updatedAt: _updatedAt, ...structure } = project;
  const canonical = JSON.stringify(structure, (_key, value: unknown) => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).sort(([left], [right]) => left < right ? -1 : Number(left > right)));
  });
  return createHash('sha256').update(canonical).digest('hex');
}

export class ProjectAuditHandler implements ProjectAuditSpec {
  constructor(
    private readonly verify: AuditVerifier,
    private readonly plan: AuditPlanner,
    private readonly feedbackBudget = DEFAULT_FEEDBACK_BYTE_BUDGET,
  ) {}

  async execute(input: ProjectAuditInput): Promise<ProjectAuditResult> {
    const { project } = input;
    const inventory = {
      pages: project.pages.map(page => ({
        name: page.name,
        templates: [...new Set(Object.values(page.components).map(component => component.templateId))],
      })),
      collections: project.collections.map(collection => collection.name),
      features: project.features,
    };
    const attempts: ProjectAuditResult['attempts'] = [];
    let baseline: AuditVerification | undefined;

    try {
      baseline = await this.verify(project, input);
      if (baseline.status === 'unavailable') {
        return { status: 'unavailable', inventory, baseline, attempts, error: baseline.error || 'Verification unavailable.' };
      }

      let current = project;
      let currentFingerprint = fingerprint(current);
      const seen = new Set([currentFingerprint]);
      for (let number = 1; number <= MAX_AUDIT_ATTEMPTS; number += 1) {
        const feedback = buildFeedback(baseline, attempts, this.feedbackBudget);
        const proposal = await this.plan(current, input, feedback);
        if (!proposal.ok) {
          attempts.push({
            number,
            assessment: proposal.assessment ?? '',
            missing: proposal.missing ?? [],
            changes: [],
            error: proposal.error,
          });
          if (!proposal.retryable) {
            return { status: 'unavailable', inventory, baseline, attempts, error: proposal.error };
          }
          continue;
        }

        const { plan } = proposal;
        const attempt: ProjectAuditResult['attempts'][number] = {
          number,
          assessment: plan.summary,
          missing: plan.unsupported,
          changes: plan.changeSummary,
        };
        attempt.diff = summarizeProjectDiff(project, plan.resultingProject);
        attempts.push(attempt);
        const nextFingerprint = fingerprint(plan.resultingProject);
        const changed = nextFingerprint !== currentFingerprint;
        if (seen.has(nextFingerprint) && (changed || baseline.status === 'failed' || current !== project)) {
          const stopReason = changed ? 'oscillation_detected' : 'no_progress';
          const error = changed ? 'Repair returned to a previously failed project state.' : 'Repair did not change the project.';
          attempt.error = error;
          return { status: 'failed', inventory, baseline, attempts, error, stopReason };
        }
        attempt.verification = changed ? await this.verify(plan.resultingProject, input) : baseline;
        if (attempt.verification.status === 'unavailable') {
          return { status: 'unavailable', inventory, baseline, attempts, error: attempt.verification.error || 'Verification unavailable.' };
        }
        if (attempt.verification.status === 'failed') {
          current = plan.resultingProject;
          currentFingerprint = nextFingerprint;
          seen.add(nextFingerprint);
          continue;
        }
        if (plan.unsupported.length > 0) {
          return { status: 'needs_work', inventory, baseline, attempts, error: 'Some requested requirements need additional work.' };
        }
        return {
          status: 'verified',
          inventory,
          baseline,
          attempts,
          candidate: changed ? plan.resultingProject : undefined,
        };
      }

      return {
        status: 'failed',
        inventory,
        baseline,
        attempts,
        error: `The project could not be verified after ${MAX_AUDIT_ATTEMPTS} attempts.`,
      };
    } catch (error) {
      return {
        status: 'unavailable',
        inventory,
        baseline,
        attempts,
        error: error instanceof Error ? error.message : 'Unexpected audit failure.',
      };
    }
  }
}
