import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, formatCommandMarkdown } from '@templateforge/core';
import { createProjectFromCompleteTemplate } from '@templateforge/templates';
import { createServer } from '../src/app.js';

describe('apps/server — Fastify + SQLite + DeepSeek integration', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-server-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('seeds fresh DB from env model/baseUrl and keeps PUT overrides across restarts', async () => {
    const first = await createServer({ dataDir: tmpDir, envApiKey: '', envModel: 'deepseek-flash', envBaseUrl: 'https://example.test' });
    try {
      const cfg = (await first.app.inject({ method: 'GET', url: '/api/ai/config' })).json();
      expect(cfg.model).toBe('deepseek-flash');
      expect(cfg.baseUrl).toBe('https://example.test');
      expect(cfg.availableModels).toEqual(expect.arrayContaining(['deepseek-flash', 'deepseek-chat', 'deepseek-reasoner', 'deepseek-v4-pro']));
      await first.app.inject({ method: 'PUT', url: '/api/ai/config', payload: { model: 'deepseek-reasoner' } });
    } finally {
      await first.app.close();
    }
    const second = await createServer({ dataDir: tmpDir, envApiKey: '', envModel: 'deepseek-flash', envBaseUrl: 'https://example.test' });
    try {
      const cfg = (await second.app.inject({ method: 'GET', url: '/api/ai/config' })).json();
      expect(cfg.model).toBe('deepseek-reasoner');
    } finally {
      await second.app.close();
    }
  });

  it('POST /api/ai/test handles reasoning, empty and malformed payloads', async () => {
    const run = async (body: () => Response) => {
      let sent: any;
      const { app } = await createServer({
        dataDir: fs.mkdtempSync(path.join(tmpDir, 't-')),
        envApiKey: 'sk-test-key',
        fetchImpl: async (_u, init) => {
          sent = JSON.parse(String(init?.body));
          return body();
        },
      });
      try {
        const res = await app.inject({ method: 'POST', url: '/api/ai/test' });
        return { res, sent };
      } finally {
        await app.close();
      }
    };
    const ok = await run(() => Response.json({ choices: [{ message: { content: '', reasoning_content: 'thinking' } }] }));
    expect(ok.res.statusCode).toBe(200);
    expect(ok.sent.max_tokens).toBe(64);
    expect((await run(() => Response.json({ choices: [{ message: { content: '' } }] }))).res.statusCode).toBe(502);
    expect((await run(() => Response.json({}))).res.statusCode).toBe(502);
    expect((await run(() => new Response('nope', { status: 200 }))).res.statusCode).toBe(502);
  });

  it('rejects commands outside the requested build stage', async () => {
    const project = createEmptyProject();
    const { app } = await createServer({
      dataDir: tmpDir,
      envApiKey: 'sk-test-stage-key',
      fetchImpl: async (_url, init) => {
        const request = JSON.parse(String(init?.body));
        expect(JSON.parse(request.messages[1].content)).toMatchObject({ stage: 'database', buildPlan: 'Add a database collection.' });
        return Response.json({ choices: [{ message: { content: JSON.stringify({ script: formatCommandMarkdown('SET mode dark') }) } }] });
      },
    });
    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/ai/generate',
        payload: { instruction: 'Build an app', project, stage: 'database', buildPlan: 'Add a database collection.' },
      });
      expect(response.statusCode).toBe(422);
      expect(response.json().errors).toContain('Operations outside this stage: SET_THEME');
    } finally {
      await app.close();
    }
  });

  it('selects a demo pack and respects the minimal performance request', async () => {
    const project = createProjectFromCompleteTemplate('project.ecommerce_store');
    const { app } = await createServer({
      dataDir: tmpDir,
      envApiKey: 'sk-stage-demo-key',
      fetchImpl: async (_url, init) => {
        const { messages } = JSON.parse(String(init?.body));
        const context = JSON.parse(messages[1].content);
        if (context.stage === 'database') {
          expect(context.availableDemoPacks.map((pack: { id: string }) => pack.id)).toContain('books');
        }
        const script = formatCommandMarkdown(context.stage === 'database' ? 'DEMO books' : 'LOOK cinematic');
        return Response.json({ choices: [{ message: { content: JSON.stringify({ script }) } }] });
      },
    });
    try {
      const request = (stage: string, project: ReturnType<typeof createEmptyProject>, instruction: string) => app.inject({
        method: 'POST',
        url: '/api/ai/generate',
        payload: { stage, project, instruction, buildPlan: 'Use the bookstore demo.' },
      });
      const database = await request('database', project, 'Show a bookstore demo');
      expect(database.statusCode, database.body).toBe(200);
      expect(database.json().resultingProject.demoPack).toBe('books');
      expect(database.json().resultingProject.collections.find((c: { id: string }) => c.id === 'products').seedData).toHaveLength(3);
      const frontend = await request('frontend', database.json().resultingProject, 'l\u00e0m web \u0111\u01a1n gi\u1ea3n, t\u1ed1i \u01b0u hi\u1ec7u n\u0103ng');
      expect(frontend.statusCode, frontend.body).toBe(200);
      expect(frontend.json().resultingProject.presentation).toBe('minimal');
      expect(frontend.json().script).toContain('LOOK minimal');
    } finally {
      await app.close();
    }
  });

  it('starts and seeds a blank ecommerce project without allowing START on an existing store', async () => {
    let script = formatCommandMarkdown('SET_SEED products [{"id":"tent","sku":"TEN-1","name":"Trail Tent","price":79,"stock":5}]');
    const { app } = await createServer({
      dataDir: tmpDir,
      envApiKey: 'sk-test-start-key',
      fetchImpl: async () => Response.json({ choices: [{ message: { content: JSON.stringify({ script }) } }] }),
    });
    try {
      const run = (project: ReturnType<typeof createEmptyProject>) => app.inject({
        method: 'POST',
        url: '/api/ai/generate',
        payload: { stage: 'database', buildPlan: 'Start a Camping store.', instruction: 'Build a camping store', project },
      });
      const created = await run(createEmptyProject());
      expect(created.statusCode, created.body).toBe(200);
      const store = created.json().resultingProject;
      expect(store.pages.map((page: { name: string }) => page.name)).toEqual([
        'Storefront', 'Product Details', 'Cart & Checkout', 'Orders', 'Admin Panel', 'Account',
      ]);
      expect(store.collections.find((collection: { id: string }) => collection.id === 'products').seedData).toMatchObject([{ name: 'Trail Tent' }]);
      script = formatCommandMarkdown('START_PROJECT project.ecommerce_store "Replacement"');
      const rejected = await run(store);
      expect(rejected.statusCode).toBe(422);
      expect(rejected.json().errors).toContain('Operations outside this stage: START_PROJECT');
    } finally {
      await app.close();
    }
  });

  it('retries a frontend response that includes a database command', async () => {
    const project = createProjectFromCompleteTemplate('project.ecommerce_store');
    let calls = 0;
    const { app } = await createServer({
      dataDir: tmpDir,
      envApiKey: 'sk-test-frontend-key',
      fetchImpl: async (_url, init) => {
        const { messages } = JSON.parse(String(init?.body));
        const context = JSON.parse(messages[1].content);
        expect(messages[0].content).not.toContain('SEED');
        expect(context.supportedOperations).not.toContain('SET_SEED');
        calls += 1;
        if (calls === 2) expect(context.validationFeedback).toContain('Operations outside this stage: SET_SEED');
        const script = formatCommandMarkdown(calls === 1
          ? 'SEED products []'
          : 'SET ec_hero.headline "PPTX Template Shop"');
        return Response.json({ choices: [{ message: { content: JSON.stringify({ script }) } }] });
      },
    });
    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/ai/generate',
        payload: { instruction: 'Sell PPTX templates', project, stage: 'frontend', buildPlan: 'Rename the storefront banner.' },
      });
      expect(response.statusCode, response.body).toBe(200);
      expect(calls).toBe(2);
      const result = response.json().resultingProject;
      expect(result.pages[0].components.ec_hero.props.headline).toBe('PPTX Template Shop');
      expect(result.collections).toEqual(project.collections);
    } finally {
      await app.close();
    }
  });

  it('uses multiline DSL to change a current storefront into a bookstore', async () => {
    const project = createProjectFromCompleteTemplate('project.ecommerce_store');
    const script = formatCommandMarkdown([
      'SET ec_hero.headline "Hiệu sách cuối tuần"',
      'OPTIONS products.category [',
      '  "Văn học", "Kỹ năng"',
      ']',
      'SEED products [',
      '  {"id":"book_1","sku":"BK-001","name":"Nhà Giả Kim","category":"Văn học","price":12.99,"stock":50,"description":"Một câu chuyện có dấu ] và }."},',
      '  {"id":"book_2","sku":"BK-002","name":"Đắc Nhân Tâm","category":"Kỹ năng","price":10.5,"stock":80}',
      ']',
      'SEED reviews []',
    ].join('\n'));
    const { app } = await createServer({
      dataDir: tmpDir,
      envApiKey: 'sk-test-bookstore-key',
      fetchImpl: async () => Response.json({ choices: [{ message: { content: JSON.stringify({ script }) } }] }),
    });
    try {
      const response = await app.inject({
        method: 'POST',
        url: '/api/ai/generate',
        payload: { instruction: 'biến web hiện tại thành web bán sách', project },
      });
      expect(response.statusCode, response.body).toBe(200);
      const result = response.json().resultingProject;
      expect(result.pages.map((page: { id: string }) => page.id)).toEqual(project.pages.map(page => page.id));
      expect(result.pages[0].components.ec_hero.props.headline).toBe('Hiệu sách cuối tuần');
      const products = result.collections.find((collection: { id: string }) => collection.id === 'products');
      expect(products.seedData.map((product: { name: string }) => product.name)).toEqual(['Nhà Giả Kim', 'Đắc Nhân Tâm']);
    } finally {
      await app.close();
    }
  });

  it('encrypts user API keys at rest and never exposes them over HTTP', async () => {
    const { app } = await createServer({ dataDir: tmpDir, envApiKey: '' });
    try {
      const putRes = await app.inject({
        method: 'PUT',
        url: '/api/ai/config',
        payload: { apiKey: 'sk-user-secret-999', model: 'deepseek-chat' },
      });
      expect(putRes.statusCode).toBe(200);
      const cfg = putRes.json();
      expect(cfg.hasApiKey).toBe(true);
      expect(JSON.stringify(cfg)).not.toContain('sk-user-secret-999');

      // Verify raw sqlite file does not contain plaintext key
      const sqliteBytes = fs.readFileSync(path.join(tmpDir, 'studio.sqlite'), 'latin1');
      expect(sqliteBytes).not.toContain('sk-user-secret-999');
    } finally {
      await app.close();
    }
  });

  it('generates validated commands via DeepSeek, records token usage, and rejects invalid AI commands safely', async () => {
    let callCount = 0;
    const mockFetch: typeof fetch = async () => {
      callCount += 1;
      const body =
        callCount === 1
          ? {
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      summary: 'Added dark theme and pie chart',
                      unsupported: [],
                      script: formatCommandMarkdown([
                        'SET mode dark',
                        'USE chart.pie TO Dashboard AS ai_pie',
                      ].join('\n')),
                    }),
                  },
                },
              ],
              usage: { prompt_tokens: 120, completion_tokens: 45, total_tokens: 165 },
            }
          : {
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      summary: 'Bad command',
                      commands: [
                        { operation: 'ADD_TEMPLATE', templateId: 'game.unknown_3d', page: 'Dashboard' },
                      ],
                    }),
                  },
                },
              ],
              usage: { prompt_tokens: 80, completion_tokens: 20, total_tokens: 100 },
            };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    const { app } = await createServer({
      dataDir: tmpDir,
      fetchImpl: mockFetch,
      envApiKey: 'sk-test-env-key',
    });

    try {
      const project = createEmptyProject({ name: 'My Budget' });

      // Valid generation
      const okRes = await app.inject({
        method: 'POST',
        url: '/api/ai/generate',
        payload: { instruction: 'Switch to dark mode and add a pie chart', project },
      });
      expect(okRes.statusCode).toBe(200);
      const okJson = okRes.json();
      expect(okJson.ok).toBe(true);
      expect(okJson.script).toContain('USE chart.pie TO Dashboard AS ai_pie');
      expect(okJson.resultingProject.theme.mode).toBe('dark');
      expect(okJson.resultingProject.pages[0].components.ai_pie.templateId).toBe('chart.pie');
      expect(okJson.usage.totalTokens).toBe(165);

      // Invalid template rejection (422)
      const badRes = await app.inject({
        method: 'POST',
        url: '/api/ai/generate',
        payload: { instruction: 'Add 3D engine', project },
      });
      expect(badRes.statusCode).toBe(422);
      expect(badRes.json().errors[0]).toContain('Unknown template');

      // Usage & history recorded
      const histRes = await app.inject({ method: 'GET', url: '/api/ai/history' });
      expect(histRes.statusCode).toBe(200);
      const hist = histRes.json();
      expect(hist.totals.requests).toBe(2);
      expect(hist.totals.totalTokens).toBe(265);
      expect(hist.items).toHaveLength(2);

      // Rate limit enforcement
      await app.inject({ method: 'PUT', url: '/api/ai/config', payload: { dailyRequestLimit: 2 } });
      const limitRes = await app.inject({
        method: 'POST',
        url: '/api/ai/generate',
        payload: { instruction: 'One more', project },
      });
      expect(limitRes.statusCode).toBe(429);
    } finally {
      await app.close();
    }
  });

  it('persists reasoning/cached tokens and retries without response_format on 400', async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const mockFetch: typeof fetch = async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)));
      if (bodies.length === 1) {
        return new Response(JSON.stringify({ error: { message: 'response_format unavailable' } }), { status: 400 });
      }
      const content = '```json\n' + JSON.stringify({ summary: 'Dark', unsupported: [], script: 'SET mode dark' }) + '\n```';
      return new Response(JSON.stringify({
        choices: [{ message: { content } }],
        usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150, prompt_cache_hit_tokens: 64, completion_tokens_details: { reasoning_tokens: 30 } },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    const { app } = await createServer({ dataDir: tmpDir, fetchImpl: mockFetch, envApiKey: 'sk-test-env-key' });
    try {
      const res = await app.inject({
        method: 'POST', url: '/api/ai/generate',
        payload: { instruction: 'Switch to dark mode', project: createEmptyProject({ name: 'P' }) },
      });
      expect(res.statusCode).toBe(200);
      expect(bodies).toHaveLength(2);
      expect(bodies[0].response_format).toEqual({ type: 'json_object' });
      expect(bodies[1].response_format).toBeUndefined();
      const hist = (await app.inject({ method: 'GET', url: '/api/ai/history' })).json();
      expect(hist.totals.reasoningTokens).toBe(30);
      expect(hist.totals.cachedTokens).toBe(64);
      expect(hist.items[0].reasoningTokens).toBe(30);
      expect(hist.items[0].cachedTokens).toBe(64);
    } finally {
      await app.close();
    }
  });

  it('persists sanitized projects in SQLite and strips any accidental secret keys', async () => {
    const { app } = await createServer({ dataDir: tmpDir });
    try {
      const proj = createEmptyProject({ id: 'exp_sync_1', name: 'Synced App' }) as any;
      proj.apiKey = 'leak-attempt';
      const putRes = await app.inject({
        method: 'PUT',
        url: '/api/projects/exp_sync_1',
        payload: proj,
      });
      expect(putRes.statusCode).toBe(200);

      const getRes = await app.inject({ method: 'GET', url: '/api/projects/exp_sync_1' });
      expect(getRes.statusCode).toBe(200);
      expect(getRes.json().project.apiKey).toBeUndefined();
      expect(getRes.json().project.name).toBe('Synced App');
    } finally {
      await app.close();
    }
  });
});
