import { expect, it, vi } from 'vitest';
import { createEmptyProject, validateAiResponse } from '@templateforge/core';
import { defaultRegistry } from '@templateforge/templates';
import { ProjectAuditHandler } from '../src/audit/handler.js';

it('stops after three failed repairs, reports each failure, and keeps the original project', async () => {
  const project = createEmptyProject({ name: 'Audit project' });
  const check = vi.fn().mockResolvedValue({ status: 'failed', checks: [], error: 'Storefront did not render' });
  const plan = vi.fn(async (candidate, _input, _previous) => ({
    ok: true as const,
    plan: validateAiResponse(JSON.stringify({
      summary: 'Proposed repair',
      commands: [{ operation: 'SET_THEME', mode: 'dark' }],
    }), candidate, defaultRegistry),
  }));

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
  expect(plan.mock.calls[1][0]).toBe(project);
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
        commands: [{ operation: 'SET_THEME', mode: prompts.length === 1 ? 'light' : 'dark' }],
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
