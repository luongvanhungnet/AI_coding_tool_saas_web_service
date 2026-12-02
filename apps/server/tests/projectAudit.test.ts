import { expect, it, vi } from 'vitest';
import { createEmptyProject, summarizeProjectDiff, ProjectAuditResultSchema, validateAiResponse } from '@templateforge/core';
import { defaultRegistry } from '@templateforge/templates';
import { readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { ProjectAuditHandler, buildFeedback } from '../src/audit/handler.js';

it('stops after three failed repairs, reports each failure, and keeps the original project', async () => {
  const project = createEmptyProject({ name: 'Audit project' });
  const check = vi.fn().mockResolvedValue({ status: 'failed', checks: [], error: 'Storefront did not render' });
  let numberOfRepairs = 0;
  const plan = vi.fn(async (candidate, _input, _previous) => {
    const repair = validateAiResponse(JSON.stringify({
      summary: 'Proposed repair',
      commands: [{ operation: 'SET_THEME', mode: 'dark' }],
    }), candidate, defaultRegistry);
    repair.resultingProject = { ...repair.resultingProject, name: 'Repair ' + ++numberOfRepairs };
    return { ok: true as const, plan: repair };
  });

  const report = await new ProjectAuditHandler(check, plan).execute({
    project,
    goal: 'Fix the storefront',
    scenario: 'web',
  });

  expect(report.status).toBe('failed');
  expect(report.attempts).toHaveLength(3);
  expect(report.attempts.map(attempt => attempt.verification?.error)).toEqual(
    Array(3).fill('Storefront did not render'),
  );
  expect(check).toHaveBeenCalledTimes(4);
  expect(plan).toHaveBeenCalledTimes(3);
  expect(plan.mock.calls[1][0]).toMatchObject({ name: 'Repair 1' });
  expect(plan.mock.calls[1][2]).toContain('Storefront did not render');
  expect(report).not.toHaveProperty('candidate');
  expect(project.theme.mode).toBe('light');
});

it('returns a tested DeepSeek candidate from the audit API after feeding it the first failure', async () => {
  const { createServer } = await import('../src/app.js');
  const fs = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'tf-audit-api-test-'));
  const project = createEmptyProject({ name: 'Store to audit' });
  const prompts: string[] = [];
  const verify = vi.fn(async (candidate) => candidate.theme.mode === 'dark'
    ? { status: 'passed' as const, checks: ['Expected heading appeared'] }
    : { status: 'failed' as const, checks: [], error: 'Expected heading missing' });
  const { app } = await createServer({
    dataDir,
    envApiKey: 'sk-test-audit-key',
    auditVerifier: verify,
    fetchImpl: async (_url, init) => {
      prompts.push(JSON.parse(String(init?.body)).messages[1].content);
      return Response.json({ choices: [{ message: { content: JSON.stringify({
        summary: 'Audited theme and heading',
        commands: prompts.length === 1
          ? [{ operation: 'SET_THEME', mode: 'dark' }, { operation: 'SET_THEME', mode: 'light' }, { operation: 'ADD_PAGE', name: 'Repair page', route: '/repair' }]
          : [{ operation: 'SET_THEME', mode: 'dark' }],
      }) } }] });
    },
  });

  try {
    const response = await app.inject({
      method: 'POST',
      url: '/api/ai/audit',
      payload: { project, goal: 'Check the store heading', scenario: 'web', expectedText: 'Store ready' },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({
      status: 'verified',
      candidate: { id: project.id, theme: { mode: 'dark' } },
      attempts: [{ verification: { status: 'failed' } }, { verification: { status: 'passed' } }],
    });
    expect(prompts[0]).toContain('Store to audit');
    expect(prompts[1]).toContain('Expected heading missing');
    expect(verify).toHaveBeenCalledTimes(3);
  } finally {
    await app.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

it('summarizes page, component, and seed-count diffs deterministically', () => {
  const before = createEmptyProject({ name: 'Diff' });
  const after = structuredClone(before);
  after.pages.push({ ...structuredClone(before.pages[0]), id: 'new-page', components: { extra: { id: 'extra' } as never } });
  after.collections.push({ id: 'c1', name: 'C', fields: [{ name: 'a', label: 'A', type: 'string' }], seedData: [{}, {}] });
  const diff = summarizeProjectDiff(before, after);
  expect(diff.pages).toEqual({ added: ['new-page'], removed: [] });
  expect(diff.components.added).toEqual(['extra']);
  expect(diff.collections).toEqual([{ id: 'c1', before: 0, after: 2 }]);
  expect(summarizeProjectDiff(after, before).pages.removed).toEqual(['new-page']);
  expect(summarizeProjectDiff(before, before)).toEqual({
    pages: { added: [], removed: [] },
    components: { added: [], removed: [], updated: [] },
    collections: [],
  });
});

it('bounds feedback under large attempt histories and keeps the latest errors', async () => {
  const huge = 'x'.repeat(50000);
  const attempts = [1, 2, 3].map(number => ({
    number, assessment: huge, missing: [], changes: [huge],
    verification: { status: 'failed' as const, checks: [huge], error: 'err' + number },
  }));
  const baseline = { status: 'failed' as const, checks: [], error: 'baseline-error' };
  const out = buildFeedback(baseline, attempts, 16 * 1024);
  expect(Buffer.byteLength(out)).toBeLessThanOrEqual(16 * 1024);
  expect(out).toContain('baseline-error');
  expect(out).toContain('err3');

  const project = createEmptyProject({ name: 'Audit project' });
  const seen: number[] = [];
  const handler = new ProjectAuditHandler(
    async () => ({ status: 'failed', checks: ['y'.repeat(30000)], error: 'boom' }),
    async (candidate, _input, feedback) => {
      seen.push(Buffer.byteLength(feedback));
      return { ok: true as const, plan: validateAiResponse(JSON.stringify({
        summary: 's'.repeat(300), commands: [{ operation: 'SET_THEME', mode: 'dark' }],
      }), candidate, defaultRegistry) };
    },
    2048,
  );
  const report = await handler.execute({ project, goal: 'g', scenario: 'web' });
  expect(seen.every(size => size <= 2048)).toBe(true);
  expect(report.attempts[0].diff).toBeDefined();
  expect(ProjectAuditResultSchema.safeParse(report).success).toBe(true);
});

it('cleans up temp directories when the verifier throws', async () => {
  const { verifyProject } = await import('../src/audit/verifyProject.js');
  const count = () => readdirSync(tmpdir()).filter(name => name.startsWith('templateforge-audit-')).length;
  const before = count();
  const broken = { ...createEmptyProject({ name: 'x' }), pages: null } as never;
  const result = await verifyProject(broken, { project: broken, goal: 'g', scenario: 'web' });
  expect(['failed', 'unavailable']).toContain(result.status);
  expect(count()).toBe(before);
});

it.each([
  { modes: ['light'], reason: 'no_progress', verificationCount: 1 },
  { modes: ['dark', 'light'], reason: 'oscillation_detected', verificationCount: 2 },
])('stops before verifying a repeated project ($reason)', async ({ modes, reason, verificationCount }) => {
  const project = createEmptyProject({ name: 'Audit project' });
  const verify = vi.fn().mockResolvedValue({ status: 'failed', checks: [], error: 'Still broken' });
  let index = 0;
  const plan = vi.fn(async candidate => {
    const repair = validateAiResponse(JSON.stringify({
      summary: 'Try changing the theme',
      commands: [{ operation: 'SET_THEME', mode: modes[index++] }],
    }), candidate, defaultRegistry);
    repair.resultingProject = { ...repair.resultingProject, updatedAt: '2026-01-01T00:00:00.000Z' };
    return { ok: true as const, plan: repair };
  });

  const report = await new ProjectAuditHandler(verify, plan).execute({ project, goal: 'Fix', scenario: 'web' });
  expect(ProjectAuditResultSchema.parse(report)).toMatchObject({ status: 'failed', stopReason: reason });
  expect(report.attempts).toHaveLength(modes.length);
  expect(plan).toHaveBeenCalledTimes(modes.length);
  expect(verify).toHaveBeenCalledTimes(verificationCount);
});
