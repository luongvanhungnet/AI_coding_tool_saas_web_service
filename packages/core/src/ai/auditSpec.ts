import { z } from 'zod';
import { ProjectSchema } from '../schema/project.js';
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

const AuditAttemptSchema = z.object({
  number: z.number().int().min(1).max(MAX_AUDIT_ATTEMPTS),
  assessment: z.string(),
  missing: z.array(z.string()),
  changes: z.array(z.string()),
  verification: AuditVerificationSchema.optional(),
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
    error: z.string(),
  }),
]);

export type ProjectAuditInput = z.infer<typeof ProjectAuditInputSchema>;
export type AuditVerification = z.infer<typeof AuditVerificationSchema>;
export type ProjectAuditResult = z.infer<typeof ProjectAuditResultSchema>;

export interface ProjectAuditSpec {
  execute(input: ProjectAuditInput): Promise<ProjectAuditResult>;
}
