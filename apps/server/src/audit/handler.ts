import {
  MAX_AUDIT_ATTEMPTS,
  type AuditVerification,
  type Project,
  type ProjectAuditInput,
  type ProjectAuditResult,
  type ProjectAuditSpec,
  type ValidatedAiPlan,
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

export class ProjectAuditHandler implements ProjectAuditSpec {
  constructor(private readonly verify: AuditVerifier, private readonly plan: AuditPlanner) {}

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

      for (let number = 1; number <= MAX_AUDIT_ATTEMPTS; number += 1) {
        const feedback = JSON.stringify({ baseline, previousAttempts: attempts });
        const proposal = await this.plan(project, input, feedback);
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
        attempts.push(attempt);
        const changed = plan.commands.length > 0;
        if (!changed && baseline.status === 'failed') {
          attempt.error = 'DeepSeek did not propose a repair for the failed checks.';
          continue;
        }
        attempt.verification = changed ? await this.verify(plan.resultingProject, input) : baseline;
        if (attempt.verification.status === 'unavailable') {
          return { status: 'unavailable', inventory, baseline, attempts, error: attempt.verification.error || 'Verification unavailable.' };
        }
        if (attempt.verification.status === 'failed') continue;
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
