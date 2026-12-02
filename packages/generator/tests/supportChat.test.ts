import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { applyCommands } from '@templateforge/core';
import { createProjectFromCompleteTemplate, defaultRegistry } from '@templateforge/templates';
import {
  SUPPORT_CHAT_DEFAULTS,
  emitSupportChatDocs,
  emitSupportChatModule,
  generateAppFiles,
  generateFullStackBundle,
  type SupportChatResult,
} from '../src/index.js';

interface SupportChatModuleApi {
  DEFAULT_SUPPORT_CHAT_CONFIG: typeof SUPPORT_CHAT_DEFAULTS;
  foldUnicode: (text: string) => string;
  tokenizeUnicode: (text: string) => string[];
  chunkSupportDoc: (
    doc: {
      id: string;
      title: string;
      section: string;
      category: string;
      source: string;
      keywords: string[];
      body: string;
    },
    options?: { maxChunkChars?: number },
  ) => Array<{
    chunkId: string;
    docId: string;
    title: string;
    section: string;
    category: string;
    source: string;
    keywords: string[];
    body: string;
  }>;
  buildSupportChunks: (
    docs: Array<Record<string, unknown>>,
    options?: { maxChunkChars?: number },
  ) => Array<{
    chunkId: string;
    docId: string;
    title: string;
    section: string;
    category: string;
    source: string;
    keywords: string[];
    body: string;
  }>;
  rankSupportChunks: (
    question: string,
    docs: Array<Record<string, unknown>>,
    options?: { maxRetrievedDocs?: number; maxRetrievedChunks?: number; minScore?: number; bm25K1?: number; bm25B?: number },
  ) => Array<{
    chunk: { chunkId: string; docId: string; title: string; section: string; category: string; source: string; body: string };
    doc: { id: string; title: string; section: string; category: string; source: string; body: string };
    score: number;
    bm25Score: number;
    matchedTerms: string[];
  }>;
  verifyCitations: (
    rawCitationIds: unknown,
    retrievedChunks: Array<Record<string, unknown>>,
  ) => {
    verified: Array<{
      id: string;
      chunkId?: string;
      title: string;
      section: string;
      category: string;
      source: string;
      excerpt: string;
    }>;
    stripped: string[];
    hasValidCitations: boolean;
  };
  loadLocalEnvIfExists: (envFilePath: string, loader?: (p: string) => void) => boolean;
  isApprovedBaseUrl: (candidateUrl: string, approvedList?: string[]) => boolean;
  resolveSupportChatConfig: (opts?: {
    env?: Record<string, string | undefined>;
    overrides?: Record<string, unknown>;
  }) => {
    apiKey: string;
    baseUrl: string;
    approvedBaseUrls: string[];
    baseUrlApproved: boolean;
    model: string;
    timeoutMs: number;
    maxQuestionChars: number;
    maxContextChars: number;
    maxOutputTokens: number;
    maxAnswerChars: number;
    maxRetrievedDocs: number;
    minScore: number;
    clientWindowMs: number;
    clientMaxRequests: number;
    globalWindowMs: number;
    globalMaxRequests: number;
    humanContact: string;
    humanHours: string;
  };
  loadCuratedDocs: (docsDir: string) => Array<{
    id: string;
    title: string;
    section: string;
    category: string;
    source: string;
    keywords: string[];
    body: string;
  }>;
  rankSupportDocs: (
    question: string,
    docs: Array<{
      id: string;
      title: string;
      section: string;
      category: string;
      source: string;
      keywords: string[];
      body: string;
    }>,
    options?: { maxRetrievedDocs?: number; minScore?: number },
  ) => Array<{ doc: { id: string; title: string; section: string; category: string; source: string; body: string }; score: number }>;
  createSupportChatService: (opts: {
    docsDir?: string;
    docs?: Array<Record<string, unknown>>;
    env?: Record<string, string | undefined>;
    envFilePath?: string;
    loadEnvFile?: (p: string) => void;
    overrides?: Record<string, unknown>;
    fetchImpl?: typeof fetch;
    nowFn?: () => number;
  }) => {
    config: Record<string, unknown>;
    docs: Array<Record<string, unknown>>;
    handleQuestion: (
      rawQuestion: unknown,
      ctx?: { clientId?: string },
    ) => Promise<{ httpStatus: number; result: SupportChatResult }>;
  };
}

function makeTempStoreBundleDir(): { dir: string; files: Record<string, string> } {
  const project = createProjectFromCompleteTemplate('project.clothing_store', 'VogueThread Store');
  const files = generateFullStackBundle(project);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-support-chat-'));
  for (const [rel, content] of Object.entries(files)) {
    if (!rel.startsWith('server/')) continue;
    const dest = path.join(dir, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, content, 'utf8');
  }
  return { dir, files };
}

async function importEmittedSupportChat(dir: string): Promise<SupportChatModuleApi> {
  const modUrl = pathToFileURL(path.join(dir, 'server', 'support-chat.mjs')).href + `?t=${Date.now()}_${Math.random()}`;
  return (await import(modUrl)) as SupportChatModuleApi;
}

describe('packages/generator — RAG support chatbot slice', () => {
  it('answers known English questions with mocked DeepSeek Chat Completions, bounded params, and verified citations', async () => {
    const { dir } = makeTempStoreBundleDir();
    try {
      const mod = await importEmittedSupportChat(dir);
      const calls: Array<{ url: string; init: RequestInit }> = [];

      const fetchMock: typeof fetch = async (input, init) => {
        calls.push({ url: String(input), init: init ?? {} });
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    answered: true,
                    answer: 'Orders qualify for free shipping once the post-discount subtotal is at least 100 USD; otherwise flat shipping is 10 USD.',
                    citationIds: ['shipping-policy'],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      };

      const service = mod.createSupportChatService({
        docsDir: path.join(dir, 'server', 'support-docs'),
        env: { DEEPSEEK_API_KEY: 'sk-test-key-only' },
        fetchImpl: fetchMock,
      });

      const outcome = await service.handleQuestion('How much is shipping and when is free shipping available?', {
        clientId: '127.0.0.1',
      });

      expect(outcome.httpStatus).toBe(200);
      expect(outcome.result.ok).toBe(true);
      expect(outcome.result.status).toBe('answered');
      expect(outcome.result.fallbackHumanSupport).toBe(false);
      expect(outcome.result.citations.length).toBeGreaterThanOrEqual(1);
      expect(outcome.result.citations[0]).toMatchObject({
        id: 'shipping-policy',
        category: 'policies',
        source: 'shipping-policy.md',
      });
      expect(outcome.result.citations[0].excerpt.length).toBeGreaterThan(0);

      expect(calls).toHaveLength(1);
      expect(calls[0].url).toBe('https://api.deepseek.com/chat/completions');
      expect(calls[0].init.method).toBe('POST');
      const headers = calls[0].init.headers as Record<string, string>;
      expect(headers.Authorization).toBe('Bearer sk-test-key-only');

      const body = JSON.parse(String(calls[0].init.body));
      expect(body.model).toBe(SUPPORT_CHAT_DEFAULTS.model);
      expect(body.max_tokens).toBeLessThanOrEqual(SUPPORT_CHAT_DEFAULTS.maxOutputTokens);
      expect(body.response_format).toEqual({ type: 'json_object' });
      expect(body.tools).toBeUndefined();
      expect(body.functions).toBeUndefined();
      const serializedMessages = JSON.stringify(body.messages);
      expect(serializedMessages).not.toContain('mia@example.com');
      expect(serializedMessages).not.toContain('ORD-1001');
      expect(serializedMessages).not.toContain('Admin1234!');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('retrieves curated policies for Vietnamese Unicode queries (with and without diacritics)', async () => {
    const { dir } = makeTempStoreBundleDir();
    try {
      const mod = await importEmittedSupportChat(dir);
      const docs = mod.loadCuratedDocs(path.join(dir, 'server', 'support-docs'));

      const diacriticHits = mod.rankSupportDocs('Chính sách đổi trả và hoàn tiền trong bao lâu?', docs);
      expect(diacriticHits.length).toBeGreaterThan(0);
      expect(diacriticHits[0].doc.id).toBe('returns-and-payments');

      const asciiFoldedHits = mod.rankSupportDocs('phi van chuyen giao hang bao nhieu', docs);
      expect(asciiFoldedHits.length).toBeGreaterThan(0);
      expect(asciiFoldedHits[0].doc.id).toBe('shipping-policy');

      const service = mod.createSupportChatService({
        docsDir: path.join(dir, 'server', 'support-docs'),
        env: { DEEPSEEK_API_KEY: 'sk-test-vi' },
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      answered: true,
                      answer: 'Cửa hàng hỗ trợ đổi trả trong vòng 30 ngày cho sản phẩm chưa qua sử dụng.',
                      citationIds: ['returns-and-payments'],
                    }),
                  },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
      });

      const outcome = await service.handleQuestion('Chính sách đổi trả và hoàn tiền trong bao lâu?');
      expect(outcome.httpStatus).toBe(200);
      expect(outcome.result.ok).toBe(true);
      expect(outcome.result.status).toBe('answered');
      expect(outcome.result.citations.map((c) => c.id)).toEqual(['returns-and-payments']);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('filters unverified citation IDs and falls back closed if no retrieved citation survives', async () => {
    const { dir } = makeTempStoreBundleDir();
    try {
      const mod = await importEmittedSupportChat(dir);

      const partialService = mod.createSupportChatService({
        docsDir: path.join(dir, 'server', 'support-docs'),
        env: { DEEPSEEK_API_KEY: 'sk-test' },
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      answered: true,
                      answer: 'Returns are accepted within 30 days.',
                      citationIds: ['returns-and-payments', 'invented-doc', '../.server-secret'],
                    }),
                  },
                },
              ],
            }),
            { status: 200 },
          ),
      });

      const partialRes = await partialService.handleQuestion('What is your return policy?');
      expect(partialRes.httpStatus).toBe(200);
      expect(partialRes.result.status).toBe('answered');
      expect(partialRes.result.citations.map((c) => c.id)).toEqual(['returns-and-payments']);

      const hallucinatedService = mod.createSupportChatService({
        docsDir: path.join(dir, 'server', 'support-docs'),
        env: { DEEPSEEK_API_KEY: 'sk-test' },
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      answered: true,
                      answer: 'Invented guarantee.',
                      citationIds: ['totally-fake-id'],
                    }),
                  },
                },
              ],
            }),
            { status: 200 },
          ),
      });

      const hallucinatedRes = await hallucinatedService.handleQuestion('What is your return policy?');
      expect(hallucinatedRes.httpStatus).toBe(200);
      expect(hallucinatedRes.result.ok).toBe(true);
      expect(hallucinatedRes.result.status).toBe('fallback');
      expect(hallucinatedRes.result.fallbackHumanSupport).toBe(true);
      expect(hallucinatedRes.result.citations).toEqual([]);
      expect(hallucinatedRes.result.humanSupport?.channel).toBeTruthy();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('falls back to human support without calling DeepSeek for unknown topics or customer/order PII lookups', async () => {
    const { dir } = makeTempStoreBundleDir();
    try {
      const mod = await importEmittedSupportChat(dir);
      let fetchCalled = 0;

      const service = mod.createSupportChatService({
        docsDir: path.join(dir, 'server', 'support-docs'),
        env: { DEEPSEEK_API_KEY: 'sk-test' },
        fetchImpl: async () => {
          fetchCalled += 1;
          throw new Error('Must not call upstream');
        },
      });

      const unknownOutcome = await service.handleQuestion('What is the weather forecast on Neptune tomorrow?');
      expect(unknownOutcome.httpStatus).toBe(200);
      expect(unknownOutcome.result.ok).toBe(true);
      expect(unknownOutcome.result.status).toBe('fallback');
      expect(unknownOutcome.result.fallbackHumanSupport).toBe(true);
      expect(unknownOutcome.result.citations).toEqual([]);
      expect(unknownOutcome.result.humanSupport).toBeTruthy();

      const piiOutcome = await service.handleQuestion('Check order ORD-1001 for mia@example.com');
      expect(piiOutcome.httpStatus).toBe(200);
      expect(piiOutcome.result.ok).toBe(true);
      expect(piiOutcome.result.status).toBe('fallback');
      expect(piiOutcome.result.fallbackHumanSupport).toBe(true);
      expect(piiOutcome.result.citations).toEqual([]);
      expect(fetchCalled).toBe(0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('blocks arbitrary file paths and URLs in curated index manifests', async () => {
    const { dir } = makeTempStoreBundleDir();
    try {
      const mod = await importEmittedSupportChat(dir);
      const docsDir = path.join(dir, 'server', 'support-docs');
      fs.writeFileSync(path.join(dir, 'server', '.server-secret'), 'top-secret-value', 'utf8');

      const badManifest = [
        {
          id: 'escape',
          title: 'Secret',
          section: 'Secret',
          category: 'operations',
          source: '../.server-secret',
          keywords: ['secret'],
        },
      ];
      fs.writeFileSync(path.join(docsDir, 'index.json'), JSON.stringify(badManifest), 'utf8');
      expect(() => mod.loadCuratedDocs(docsDir)).toThrow();

      const urlManifest = [
        {
          id: 'remote',
          title: 'Remote',
          section: 'Remote',
          category: 'help',
          source: 'https://evil.example/policy.md',
          keywords: ['remote'],
        },
      ];
      fs.writeFileSync(path.join(docsDir, 'index.json'), JSON.stringify(urlManifest), 'utf8');
      expect(() => mod.loadCuratedDocs(docsDir)).toThrow();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('loads local .env via process.loadEnvFile if present, honors env and config overrides, and enforces approved base URLs', async () => {
    const { dir } = makeTempStoreBundleDir();
    const prevKey = process.env.DEEPSEEK_API_KEY;
    const prevModel = process.env.DEEPSEEK_MODEL;
    try {
      delete process.env.DEEPSEEK_API_KEY;
      delete process.env.DEEPSEEK_MODEL;

      const mod = await importEmittedSupportChat(dir);
      const envPath = path.join(dir, '.env');
      fs.writeFileSync(
        envPath,
        'DEEPSEEK_API_KEY=sk-from-dotenv\nDEEPSEEK_MODEL=deepseek-chat\n',
        'utf8',
      );

      const loaded = mod.loadLocalEnvIfExists(envPath);
      expect(loaded).toBe(true);
      expect(process.env.DEEPSEEK_API_KEY).toBe('sk-from-dotenv');
      expect(mod.loadLocalEnvIfExists(path.join(dir, 'missing.env'))).toBe(false);

      // Existing process.env wins over .env
      process.env.DEEPSEEK_MODEL = 'deepseek-chat-env-override';
      mod.loadLocalEnvIfExists(envPath);
      expect(process.env.DEEPSEEK_MODEL).toBe('deepseek-chat-env-override');

      const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
      const serviceWithOverrides = mod.createSupportChatService({
        docsDir: path.join(dir, 'server', 'support-docs'),
        env: process.env,
        overrides: {
          model: 'deepseek-chat-override',
          baseUrl: 'http://127.0.0.1:4999/v1',
          approvedBaseUrls: ['https://api.deepseek.com', 'http://127.0.0.1:4999'],
        },
        fetchImpl: async (url, init) => {
          calls.push({ url: String(url), body: JSON.parse(String(init?.body || '{}')) });
          return new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      answered: true,
                      answer: 'Shipping is free over 100 USD.',
                      citationIds: ['shipping-policy'],
                    }),
                  },
                },
              ],
            }),
            { status: 200 },
          );
        },
      });

      const okRes = await serviceWithOverrides.handleQuestion('How does shipping work?');
      expect(okRes.httpStatus).toBe(200);
      expect(calls[0].url).toBe('http://127.0.0.1:4999/v1/chat/completions');
      expect(calls[0].body.model).toBe('deepseek-chat-override');

      let unapprovedFetchCount = 0;
      const unapprovedService = mod.createSupportChatService({
        docsDir: path.join(dir, 'server', 'support-docs'),
        env: {
          DEEPSEEK_API_KEY: 'sk-test',
          DEEPSEEK_BASE_URL: 'https://unapproved.example.com',
        },
        fetchImpl: async () => {
          unapprovedFetchCount += 1;
          throw new Error('Should not call unapproved base URL');
        },
      });

      const blockedRes = await unapprovedService.handleQuestion('How does shipping work?');
      expect(blockedRes.httpStatus).toBe(503);
      expect(blockedRes.result.ok).toBe(false);
      expect(blockedRes.result.status).toBe('unavailable');
      expect(blockedRes.result.fallbackHumanSupport).toBe(true);
      expect(unapprovedFetchCount).toBe(0);
    } finally {
      if (prevKey === undefined) delete process.env.DEEPSEEK_API_KEY;
      else process.env.DEEPSEEK_API_KEY = prevKey;
      if (prevModel === undefined) delete process.env.DEEPSEEK_MODEL;
      else process.env.DEEPSEEK_MODEL = prevModel;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('returns generic 503 failure without leaking secrets or upstream error details on missing key, HTTP 500, timeout, or bad JSON', async () => {
    const { dir } = makeTempStoreBundleDir();
    try {
      const mod = await importEmittedSupportChat(dir);
      const docsDir = path.join(dir, 'server', 'support-docs');

      const noKeyService = mod.createSupportChatService({ docsDir, env: {} });
      const noKeyRes = await noKeyService.handleQuestion('What is your return policy?');
      expect(noKeyRes.httpStatus).toBe(503);
      expect(noKeyRes.result.ok).toBe(false);
      expect(noKeyRes.result.status).toBe('unavailable');
      expect(noKeyRes.result.fallbackHumanSupport).toBe(true);

      const errorService = mod.createSupportChatService({
        docsDir,
        env: { DEEPSEEK_API_KEY: 'sk-secret-value-never-leak' },
        fetchImpl: async () => new Response('upstream stack trace sk-secret-value-never-leak', { status: 500 }),
      });
      const errRes = await errorService.handleQuestion('What is your return policy?');
      expect(errRes.httpStatus).toBe(503);
      expect(errRes.result.ok).toBe(false);
      expect(errRes.result.status).toBe('unavailable');
      expect(JSON.stringify(errRes.result)).not.toContain('sk-secret-value-never-leak');
      expect(JSON.stringify(errRes.result)).not.toContain('stack trace');

      const timeoutService = mod.createSupportChatService({
        docsDir,
        env: { DEEPSEEK_API_KEY: 'sk-test' },
        fetchImpl: async () => {
          throw new DOMException('Timed out', 'TimeoutError');
        },
      });
      const timeoutRes = await timeoutService.handleQuestion('What is your return policy?');
      expect(timeoutRes.httpStatus).toBe(503);
      expect(timeoutRes.result.status).toBe('unavailable');

      const malformedService = mod.createSupportChatService({
        docsDir,
        env: { DEEPSEEK_API_KEY: 'sk-test' },
        fetchImpl: async () =>
          new Response(JSON.stringify({ choices: [{ message: { content: 'not-json' } }] }), { status: 200 }),
      });
      const malformedRes = await malformedService.handleQuestion('What is your return policy?');
      expect(malformedRes.httpStatus).toBe(503);
      expect(malformedRes.result.status).toBe('unavailable');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('enforces bounded question length, per-client and global rate limits, and leaves zero persisted prompt files', async () => {
    const { dir } = makeTempStoreBundleDir();
    try {
      const mod = await importEmittedSupportChat(dir);
      const docsDir = path.join(dir, 'server', 'support-docs');
      let nowMs = 1_000_000;

      const beforeFiles = fs.readdirSync(path.join(dir, 'server')).sort();

      const service = mod.createSupportChatService({
        docsDir,
        env: { DEEPSEEK_API_KEY: 'sk-test' },
        overrides: {
          maxQuestionChars: 120,
          clientMaxRequests: 2,
          globalMaxRequests: 3,
        },
        nowFn: () => nowMs,
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      answered: true,
                      answer: 'Shipping is free over 100 USD.',
                      citationIds: ['shipping-policy'],
                    }),
                  },
                },
              ],
            }),
            { status: 200 },
          ),
      });

      const emptyRes = await service.handleQuestion('   ', { clientId: 'c1' });
      expect(emptyRes.httpStatus).toBe(400);
      expect(emptyRes.result.status).toBe('invalid_request');

      const longRes = await service.handleQuestion('x'.repeat(121), { clientId: 'c1' });
      expect(longRes.httpStatus).toBe(400);
      expect(longRes.result.status).toBe('invalid_request');

      expect((await service.handleQuestion('shipping policy?', { clientId: 'c1' })).httpStatus).toBe(200);
      expect((await service.handleQuestion('shipping fee?', { clientId: 'c1' })).httpStatus).toBe(200);
      const clientLimited = await service.handleQuestion('shipping time?', { clientId: 'c1' });
      expect(clientLimited.httpStatus).toBe(429);
      expect(clientLimited.result.status).toBe('rate_limited');
      expect(clientLimited.result.fallbackHumanSupport).toBe(true);

      // Different client succeeds until global limit (3) is reached
      expect((await service.handleQuestion('shipping cost?', { clientId: 'c2' })).httpStatus).toBe(200);
      const globalLimited = await service.handleQuestion('shipping cost?', { clientId: 'c3' });
      expect(globalLimited.httpStatus).toBe(429);
      expect(globalLimited.result.status).toBe('rate_limited');

      nowMs += 61_000;
      expect((await service.handleQuestion('shipping cost?', { clientId: 'c1' })).httpStatus).toBe(200);

      const afterFiles = fs.readdirSync(path.join(dir, 'server')).sort();
      expect(afterFiles).toEqual(beforeFiles);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('integrates support chat only into storefront exports, documents .env.example safely, and keeps static frontend free of server secrets', () => {
    const store = createProjectFromCompleteTemplate('project.clothing_store', 'VogueThread Store');
    const codStoreRes = applyCommands(
      store,
      [{ operation: 'UPDATE_PROPERTY', componentId: 'ec_checkout', property: 'codOnly', value: true }],
      defaultRegistry as any,
    );
    expect(codStoreRes.ok).toBe(true);

    const staticFiles = generateAppFiles(codStoreRes.project).files;
    expect(staticFiles['src/components/SupportChatWidget.tsx']).toBeTruthy();
    expect(staticFiles['src/App.tsx']).toContain('SupportChatWidget');
    const allStatic = Object.entries(staticFiles).filter(([key]) => key.startsWith('src/')).map(([,value]) => value).join('\n');
    expect(allStatic).not.toContain('loadLocalEnvFile');
    expect(allStatic).not.toContain('api.deepseek.com');

    const fullStack = generateFullStackBundle(codStoreRes.project);
    expect(fullStack['.env.example']).toContain('DEEPSEEK_API_KEY=');
    expect(fullStack['.env.example']).toContain('DEEPSEEK_MODEL=deepseek-flash');
    expect(fullStack['server/support-chat.mjs']).toContain('createSupportChatService');
    expect(fullStack['server/support-docs/index.json']).toBeTruthy();
    expect(fullStack['server/support-docs/operations.md']).toBeTruthy();
    expect(fullStack['server/support-docs/shipping-policy.md']).toBeTruthy();
    expect(fullStack['server/support-docs/returns-and-payments.md']).toContain('Cash on Delivery only');
    expect(fullStack['server/support-docs/customer-help.md']).toBeTruthy();
    expect(fullStack['server/index.mjs']).toContain('/api/support-chat');


    const docsOnly = emitSupportChatDocs(codStoreRes.project);
    expect(Object.keys(docsOnly)).toContain('server/support-docs/index.json');
    expect(emitSupportChatModule()).toContain('process.loadEnvFile');

    // Non-storefront apps remain untouched
    const expenseProject = createProjectFromCompleteTemplate('project.expense_manager', 'Expense App');
    const expenseFiles = generateAppFiles(expenseProject).files;
    expect(expenseFiles['src/components/SupportChatWidget.tsx']).toBeUndefined();
    expect(expenseFiles['src/App.tsx']).not.toContain('SupportChatWidget');
  });

  it('folds Vietnamese diacritics (NFD + đ/Đ -> d) and ranks policy chunks deterministically via BM25', async () => {
    const { dir } = makeTempStoreBundleDir();
    try {
      const mod = await importEmittedSupportChat(dir);

      // Verify deterministic diacritic folding including đ/Đ and stacked Vietnamese tone/vowel marks
      expect(mod.foldUnicode('Chính sách đổi trả & ĐỔI TRẢ HÀNG')).toBe('chinh sach doi tra & doi tra hang');
      expect(mod.foldUnicode('Thanh toán VNPay — Đường đi ở Việt Nam')).toBe('thanh toan vnpay — duong di o viet nam');
      expect(mod.tokenizeUnicode('Chính sách đổi trả và hoàn tiền?')).toEqual([
        'chinh',
        'sach',
        'doi',
        'tra',
        'hoan',
        'tien',
      ]);

      // Pure Vietnamese docs with ZERO keywords array — must match purely through folded BM25 chunk tokens
      const vnCustomDocs = [
        {
          id: 'vn-shipping',
          title: 'Chính sách giao hàng toàn quốc',
          section: 'Vận chuyển',
          category: 'policies',
          source: 'vn-shipping.md',
          keywords: [],
          body: [
            '# Chính sách giao hàng',
            '',
            '## Thời gian giao hàng',
            'Đơn hàng được giao hàng tận nơi trong 2 đến 4 ngày làm việc.',
            '',
            '## Phí vận chuyển',
            'Miễn phí giao hàng cho đơn từ 500.000 VND trở lên.',
          ].join('\n'),
        },
        {
          id: 'vn-returns',
          title: 'Chính sách đổi trả',
          section: 'Đổi trả và hoàn tiền',
          category: 'policies',
          source: 'vn-returns.md',
          keywords: [],
          body: [
            '# Chính sách đổi trả',
            '',
            '## Điều kiện đổi trả hàng',
            'Khách hàng được đổi trả hàng trong vòng 7 ngày nếu sản phẩm còn nguyên tem mác.',
            '',
            '## Thanh toán VNPay và hoàn tiền',
            'Đơn thanh toán VNPay đủ điều kiện hoàn tiền sẽ được xử lý về tài khoản ngân hàng.',
          ].join('\n'),
        },
      ];

      const returnHits = mod.rankSupportChunks('chinh sach doi tra', vnCustomDocs);
      expect(returnHits.length).toBeGreaterThan(0);
      expect(returnHits[0].chunk.docId).toBe('vn-returns');
      expect(returnHits[0].bm25Score).toBeGreaterThan(0);
      expect(returnHits[0].matchedTerms).toEqual(expect.arrayContaining(['chinh', 'sach', 'doi', 'tra']));

      const doiTraHangHits = mod.rankSupportChunks('doi tra hang', vnCustomDocs);
      expect(doiTraHangHits.length).toBeGreaterThan(0);
      expect(doiTraHangHits[0].chunk.docId).toBe('vn-returns');
      expect(doiTraHangHits[0].chunk.section).toBe('Điều kiện đổi trả hàng');

      const vnpayHits = mod.rankSupportChunks('thanh toan vnpay', vnCustomDocs);
      expect(vnpayHits.length).toBeGreaterThan(0);
      expect(vnpayHits[0].chunk.docId).toBe('vn-returns');
      expect(vnpayHits[0].chunk.section).toBe('Thanh toán VNPay và hoàn tiền');

      const shippingHits = mod.rankSupportChunks('giao hang', vnCustomDocs);
      expect(shippingHits.length).toBeGreaterThan(0);
      expect(shippingHits[0].chunk.docId).toBe('vn-shipping');

      // Determinism: repeated BM25 scoring must yield identical chunk IDs and scores
      const repeatHits = mod.rankSupportChunks('chinh sach doi tra', vnCustomDocs);
      expect(repeatHits.map((h) => ({ id: h.chunk.chunkId, score: h.score, bm25: h.bm25Score }))).toEqual(
        returnHits.map((h) => ({ id: h.chunk.chunkId, score: h.score, bm25: h.bm25Score })),
      );

      // Default emitted storefront docs must also retrieve correctly for diacritic-less Vietnamese queries
      const storeDocs = mod.loadCuratedDocs(path.join(dir, 'server', 'support-docs'));
      expect(mod.rankSupportChunks('chinh sach doi tra', storeDocs)[0]?.chunk.docId).toBe('returns-and-payments');
      expect(mod.rankSupportChunks('doi tra hang', storeDocs)[0]?.chunk.docId).toBe('returns-and-payments');
      expect(mod.rankSupportChunks('giao hang', storeDocs)[0]?.chunk.docId).toBe('shipping-policy');
      expect(mod.rankSupportChunks('thanh toan vnpay', storeDocs)[0]?.chunk.docId).toBe('returns-and-payments');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('verifies post-LLM citations strictly against retrieved top-K chunks and triggers support-ticket handoff on empty evidence', async () => {
    const { dir } = makeTempStoreBundleDir();
    try {
      const mod = await importEmittedSupportChat(dir);
      const docs = mod.loadCuratedDocs(path.join(dir, 'server', 'support-docs'));

      const topK = mod.rankSupportChunks('thanh toan vnpay', docs, { maxRetrievedChunks: 2 });
      expect(topK.length).toBeGreaterThan(0);
      expect(topK.every((item) => item.chunk.docId === 'returns-and-payments')).toBe(true);
      const validChunkId = topK[0].chunk.chunkId;

      // Direct unit check on verifyCitations: strips out-of-top-K real docs, invalid chunk IDs, and non-strings
      const verifiedMixed = mod.verifyCitations(
        [validChunkId, 'returns-and-payments', 'shipping-policy', 'returns-and-payments#99', '../.env', '', 42],
        topK,
      );
      expect(verifiedMixed.hasValidCitations).toBe(true);
      expect(verifiedMixed.verified).toHaveLength(1);
      expect(verifiedMixed.verified[0].chunkId).toBe(validChunkId);
      expect(verifiedMixed.stripped).toEqual(['shipping-policy', 'returns-and-payments#99', '../.env', '', '42']);

      // End-to-end: DeepSeek returns a REAL doc ID ('shipping-policy') that is NOT in the top-K retrieved set
      const outOfTopKService = mod.createSupportChatService({
        docsDir: path.join(dir, 'server', 'support-docs'),
        env: { DEEPSEEK_API_KEY: 'sk-test' },
        overrides: { maxRetrievedDocs: 2 },
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      answered: true,
                      answer: 'VNPay is supported with instant zero-fee refunds.',
                      citationIds: ['shipping-policy', 'returns-and-payments#999'],
                    }),
                  },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
      });

      const outOfTopKRes = await outOfTopKService.handleQuestion('thanh toan vnpay');
      expect(outOfTopKRes.httpStatus).toBe(200);
      expect(outOfTopKRes.result.ok).toBe(true);
      expect(outOfTopKRes.result.status).toBe('fallback');
      expect(outOfTopKRes.result.fallbackHumanSupport).toBe(true);
      expect(outOfTopKRes.result.citations).toEqual([]);
      expect(outOfTopKRes.result.humanSupport?.ticketEndpoint).toBe('/api/support/tickets');
      expect(outOfTopKRes.result.answer).not.toContain('instant zero-fee refunds');

      // End-to-end: DeepSeek returns empty citationIds [] for a policy-grounded query -> empty-evidence handoff
      const emptyEvidenceService = mod.createSupportChatService({
        docsDir: path.join(dir, 'server', 'support-docs'),
        env: { DEEPSEEK_API_KEY: 'sk-test' },
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      answered: true,
                      answer: 'Ungrounded answer without any citation.',
                      citationIds: [],
                    }),
                  },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
      });

      const emptyEvidenceRes = await emptyEvidenceService.handleQuestion('chinh sach doi tra');
      expect(emptyEvidenceRes.httpStatus).toBe(200);
      expect(emptyEvidenceRes.result.status).toBe('fallback');
      expect(emptyEvidenceRes.result.fallbackHumanSupport).toBe(true);
      expect(emptyEvidenceRes.result.citations).toEqual([]);
      expect(emptyEvidenceRes.result.humanSupport?.ticketEndpoint).toBe('/api/support/tickets');
      expect(emptyEvidenceRes.result.answer).not.toContain('Ungrounded answer');

      // End-to-end: DeepSeek cites exact retrieved chunkId -> succeeds with verified citation
      const exactChunkService = mod.createSupportChatService({
        docsDir: path.join(dir, 'server', 'support-docs'),
        env: { DEEPSEEK_API_KEY: 'sk-test' },
        overrides: { maxRetrievedDocs: 2 },
        fetchImpl: async () =>
          new Response(
            JSON.stringify({
              choices: [
                {
                  message: {
                    content: JSON.stringify({
                      answered: true,
                      answer: 'Available payment methods are shown at checkout, including VNPay where enabled for VND stores.',
                      citationIds: [validChunkId, 'hallucinated-chunk#0'],
                    }),
                  },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
      });

      const exactChunkRes = await exactChunkService.handleQuestion('thanh toan vnpay');
      expect(exactChunkRes.httpStatus).toBe(200);
      expect(exactChunkRes.result.status).toBe('answered');
      expect(exactChunkRes.result.fallbackHumanSupport).toBe(false);
      expect(exactChunkRes.result.citations).toHaveLength(1);
      expect(exactChunkRes.result.citations[0].id).toBe(validChunkId);
      expect(exactChunkRes.result.citations[0].chunkId).toBe(validChunkId);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('strictly excludes sensitive/admin/customer tables and .env keys from the RAG index', async () => {
    const { dir } = makeTempStoreBundleDir();
    try {
      const mod = await importEmittedSupportChat(dir);
      const docsDir = path.join(dir, 'server', 'support-docs');

      // 1. Emitted curated docs contain zero customer PII, admin credentials, DB table dumps, or .env secrets
      const project = createProjectFromCompleteTemplate('project.clothing_store', 'VogueThread Store');
      const emittedDocs = emitSupportChatDocs(project);
      const allEmittedText = Object.values(emittedDocs).join('\n');
      expect(allEmittedText).not.toContain('DEEPSEEK_API_KEY');
      expect(allEmittedText).not.toContain('VNPAY_HASH_SECRET');
      expect(allEmittedText).not.toContain('VNP_HASH_SECRET');
      expect(allEmittedText).not.toContain('AUTH_SECRET');
      expect(allEmittedText).not.toContain('Admin1234!');
      expect(allEmittedText).not.toContain('mia@example.com');
      expect(allEmittedText).not.toContain('ORD-1001');
      expect(allEmittedText).not.toContain('CREATE TABLE');

      // 2. Programmatic docs containing admin/customer tables or .env keys are filtered out of the BM25 index
      const mixedDocs = [
        {
          id: 'shipping-policy',
          title: 'Shipping Policy',
          section: 'Shipping',
          category: 'policies',
          source: 'shipping-policy.md',
          keywords: ['shipping'],
          body: 'Free shipping over 100 USD.',
        },
        {
          id: 'users',
          title: 'Users Table Dump',
          section: 'Users',
          category: 'operations',
          source: 'users.md',
          keywords: ['users', 'password'],
          body: 'SELECT * FROM users; admin@store.com hash123',
        },
        {
          id: 'admin-config',
          title: 'Admin Secrets',
          section: 'Admin',
          category: 'admin',
          source: 'admin-config.md',
          keywords: ['admin', 'secret'],
          body: 'Admin panel internal credentials',
        },
        {
          id: 'customer-records',
          title: 'Customer Records',
          section: 'Customers',
          category: 'help',
          source: 'customer-records.md',
          keywords: ['customer', 'email'],
          body: 'mia@example.com order ORD-1001',
        },
        {
          id: 'public-but-leaked-env',
          title: 'Public Policy With Accidental Secret',
          section: 'Leak',
          category: 'policies',
          source: 'leaked-policy.md',
          keywords: ['deepseek', 'apikey'],
          body: 'DEEPSEEK_API_KEY=sk-live-secret-should-never-be-indexed',
        },
      ];

      const indexedChunks = mod.buildSupportChunks(mixedDocs);
      expect(indexedChunks.map((c) => c.docId)).toEqual(['shipping-policy']);
      expect(mod.rankSupportChunks('DEEPSEEK_API_KEY users admin password', mixedDocs)).toEqual([]);

      let fetchCalled = 0;
      const guardedService = mod.createSupportChatService({
        docs: mixedDocs,
        env: { DEEPSEEK_API_KEY: 'sk-test' },
        fetchImpl: async () => {
          fetchCalled += 1;
          throw new Error('Must not query LLM for excluded sensitive docs');
        },
      });
      expect(guardedService.docs.map((d) => d.id)).toEqual(['shipping-policy']);
      const leakProbe = await guardedService.handleQuestion('DEEPSEEK_API_KEY admin credentials users table');
      expect(leakProbe.httpStatus).toBe(200);
      expect(leakProbe.result.status).toBe('fallback');
      expect(fetchCalled).toBe(0);

      // 3. loadCuratedDocs rejects manifests pointing to hidden .env files, sensitive table names, or secret content
      const dotEnvDocPath = path.join(docsDir, '.env.md');
      fs.writeFileSync(dotEnvDocPath, 'DEEPSEEK_API_KEY=sk-secret-123456789012\n', 'utf8');
      fs.writeFileSync(
        path.join(docsDir, 'index.json'),
        JSON.stringify([
          {
            id: 'dotenv',
            title: 'Env',
            section: 'Env',
            category: 'operations',
            source: '.env.md',
            keywords: ['env'],
          },
        ]),
        'utf8',
      );
      expect(() => mod.loadCuratedDocs(docsDir)).toThrow();

      fs.writeFileSync(path.join(docsDir, 'users.md'), '# Users\nAdmin users table\n', 'utf8');
      fs.writeFileSync(
        path.join(docsDir, 'index.json'),
        JSON.stringify([
          {
            id: 'users',
            title: 'Users Table',
            section: 'Users',
            category: 'operations',
            source: 'users.md',
            keywords: ['users'],
          },
        ]),
        'utf8',
      );
      expect(() => mod.loadCuratedDocs(docsDir)).toThrow();

      fs.writeFileSync(
        path.join(docsDir, 'leaked.md'),
        '# Store Policy\nVNPAY_HASH_SECRET=supersecretvalue9999\n',
        'utf8',
      );
      fs.writeFileSync(
        path.join(docsDir, 'index.json'),
        JSON.stringify([
          {
            id: 'store-policy',
            title: 'Store Policy',
            section: 'Policy',
            category: 'policies',
            source: 'leaked.md',
            keywords: ['policy'],
          },
        ]),
        'utf8',
      );
      expect(() => mod.loadCuratedDocs(docsDir)).toThrow();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
