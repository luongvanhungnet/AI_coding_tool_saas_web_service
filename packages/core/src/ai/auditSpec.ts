import { z } from 'zod';
import { ProjectSchema, type Project } from '../schema/project.js';
import { MAX_AI_PROMPT_LENGTH } from './prompt.js';

export const MAX_AUDIT_ATTEMPTS = 3;
export const MAX_AUDIT_GOAL_LENGTH = MAX_AI_PROMPT_LENGTH;

export const ProjectAuditInputSchema = z.object({
  project: ProjectSchema,
  goal: z.string().trim().min(1).max(MAX_AUDIT_GOAL_LENGTH),
  scenario: z.enum(['web', 'cod']),
  expectedText: z.string().trim().min(1).max(200).optional(),
});

export const AuditVerificationSchema = z.object({
  status: z.enum(['passed', 'failed', 'unavailable']),
  checks: z.array(z.string()),
  error: z.string().optional(),
});

export const ProjectDiffSchema = z.object({
  pages: z.object({ added: z.array(z.string()), removed: z.array(z.string()) }),
  components: z.object({ added: z.array(z.string()), removed: z.array(z.string()), updated: z.array(z.string()) }),
  collections: z.array(z.object({ id: z.string(), before: z.number().int(), after: z.number().int() })),
});
export type ProjectDiff = z.infer<typeof ProjectDiffSchema>;

const stable = (value: unknown): string => JSON.stringify(value, (_key, v) =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
    : v);

export function summarizeProjectDiff(before: Project, after: Project): ProjectDiff {
  const pageIds = (project: Project) => new Set(project.pages.map(page => page.id));
  const components = (project: Project) => new Map(project.pages.flatMap(page => Object.entries(page.components)));
  const bp = pageIds(before), ap = pageIds(after);
  const bc = components(before), ac = components(after);
  const sorted = (items: Iterable<string>) => [...items].sort();
  const seeds = (project: Project) => new Map(project.collections.map(c => [c.id, c.seedData.length]));
  const bs = seeds(before), as = seeds(after);
  return {
    pages: { added: sorted([...ap].filter(id => !bp.has(id))), removed: sorted([...bp].filter(id => !ap.has(id))) },
    components: {
      added: sorted([...ac.keys()].filter(id => !bc.has(id))),
      removed: sorted([...bc.keys()].filter(id => !ac.has(id))),
      updated: sorted([...ac.keys()].filter(id => bc.has(id) && stable(bc.get(id)) !== stable(ac.get(id)))),
    },
    collections: sorted(new Set([...bs.keys(), ...as.keys()]))
      .map(id => ({ id, before: bs.get(id) ?? 0, after: as.get(id) ?? 0 }))
      .filter(entry => entry.before !== entry.after),
  };
}

const AuditAttemptSchema = z.object({
  number: z.number().int().min(1).max(MAX_AUDIT_ATTEMPTS),
  assessment: z.string(),
  missing: z.array(z.string()),
  changes: z.array(z.string()),
  verification: AuditVerificationSchema.optional(),
  diff: ProjectDiffSchema.optional(),
  error: z.string().optional(),
});

const AuditReportSchema = z.object({
  inventory: z.object({
    pages: z.array(z.object({ name: z.string(), templates: z.array(z.string()) })),
    collections: z.array(z.string()),
    features: z.array(z.string()),
  }),
  baseline: AuditVerificationSchema.optional(),
  attempts: z.array(AuditAttemptSchema).max(MAX_AUDIT_ATTEMPTS),
});

export const ProjectAuditResultSchema = z.discriminatedUnion('status', [
  AuditReportSchema.extend({
    status: z.literal('verified'),
    candidate: ProjectSchema.optional(),
  }),
  AuditReportSchema.extend({
    status: z.enum(['failed', 'needs_work', 'unavailable']),
    stopReason: z.enum(['no_progress', 'oscillation_detected']).optional(),
    error: z.string(),
  }),
]);

export type ProjectAuditInput = z.infer<typeof ProjectAuditInputSchema>;
export type AuditVerification = z.infer<typeof AuditVerificationSchema>;
export type ProjectAuditResult = z.infer<typeof ProjectAuditResultSchema>;

export interface ProjectAuditSpec {
  execute(input: ProjectAuditInput): Promise<ProjectAuditResult>;
}
