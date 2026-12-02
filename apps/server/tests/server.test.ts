import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEMO_PACKS,
  createEmptyProject,
  formatCommandMarkdown,
  isSafeUrl,
  validateDemoCatalog,
} from '@templateforge/core';
import { createProjectFromCompleteTemplate } from '@templateforge/templates';
import { DatabaseSync } from 'node:sqlite';
import { createServer } from '../src/app.js';
import {
  SecretDecryptionError,
  decryptSecret,
  decryptSecretWithKey,
  encryptSecret,
  encryptSecretWithKey,
  generateMasterKey,
  reencryptSecret,
  rotateEncryptionKey,
} from '../src/crypto.js';
import { StudioDatabase } from '../src/db.js';
import {
  DemoCatalogValidationError,
  createDemoCatalog,
  seedDemoCatalog,
  type DemoCatalogPgClient,
} from '../src/demoCatalog.js';

describe('apps/server — AES-256-GCM crypto & key rotation', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-crypto-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('round-trips secrets via dataDir and explicit keys with unique IVs', () => {
    const apiKey = 'sk-roundtrip-secret-abc123-đặc-biệt';
    const c1 = encryptSecret(apiKey, tmpDir);
    const c2 = encryptSecret(apiKey, tmpDir);
    expect(c1).not.toBe(c2);
    expect(decryptSecret(c1, tmpDir)).toBe(apiKey);
    expect(decryptSecret(c2, tmpDir)).toBe(apiKey);

    // Empty string round-trip
    const emptyCipher = encryptSecret('', tmpDir);
    expect(decryptSecret(emptyCipher, tmpDir)).toBe('');

    // Explicit Buffer and hex string master keys
    const keyBuf = generateMasterKey();
    const keyHex = keyBuf.toString('hex');
    const cBuf = encryptSecretWithKey(apiKey, keyBuf);
    expect(decryptSecretWithKey(cBuf, keyHex)).toBe(apiKey);
    expect(decryptSecretWithKey(cBuf, keyBuf)).toBe(apiKey);
  });

  it('rotates encryption keys cleanly and rejects invalid keys without leaking secrets', () => {
    const rawSecret = 'sk-rotate-me-secret-987654';
    const oldKey = generateMasterKey();
    const newKey = generateMasterKey();
    const oldPayload = encryptSecretWithKey(rawSecret, oldKey);

    const rotatedPayload = rotateEncryptionKey(oldKey, newKey, oldPayload);
    expect(rotatedPayload).not.toBe(oldPayload);
    expect(decryptSecretWithKey(rotatedPayload, newKey)).toBe(rawSecret);

    // Alias reencryptSecret works identically
    const thirdKey = generateMasterKey();
    const reencrypted = reencryptSecret(newKey.toString('hex'), thirdKey.toString('hex'), rotatedPayload);
    expect(decryptSecretWithKey(reencrypted, thirdKey)).toBe(rawSecret);

    // Old key can no longer decrypt rotated payload
    let oldErr: unknown;
    try {
      decryptSecretWithKey(rotatedPayload, oldKey);
    } catch (err) {
      oldErr = err;
    }
    expect(oldErr).toBeInstanceOf(SecretDecryptionError);
    expect((oldErr as SecretDecryptionError).code).toBe('AUTH_FAILED');
    expect(String(oldErr)).not.toContain(rawSecret);
    expect(String(oldErr)).not.toContain(oldKey.toString('hex'));
    expect(String(oldErr)).not.toContain(newKey.toString('hex'));

    // Invalid key formats throw SecretDecryptionError with INVALID_KEY
    expect(() => rotateEncryptionKey('not-a-hex-key', newKey, oldPayload)).toThrow(SecretDecryptionError);
    expect(() => rotateEncryptionKey(oldKey, Buffer.alloc(16), oldPayload)).toThrow(SecretDecryptionError);
    try {
      rotateEncryptionKey(oldKey, 'deadbeef', oldPayload);
    } catch (err) {
      expect(err).toBeInstanceOf(SecretDecryptionError);
      expect((err as SecretDecryptionError).code).toBe('INVALID_KEY');
      expect(String(err)).not.toContain('deadbeef');
      expect(String(err)).not.toContain(oldKey.toString('hex'));
    }
  });

  it('rejects tampered ciphertext, tampered IV/tag, truncated auth tags, and malformed envelopes', () => {
    const rawSecret = 'sk-tamper-sensitive-xyz789';
    const key = generateMasterKey();
    const payload = encryptSecretWithKey(rawSecret, key);
    const [ivB64, tagB64, dataB64] = payload.split(':');

    const flipFirstByte = (b64: string): string => {
      const buf = Buffer.from(b64, 'base64');
      buf[0] ^= 0xff;
      return buf.toString('base64');
    };

    // Tampered ciphertext, IV, and auth tag -> AUTH_FAILED
    const tamperedCases = [
      `${ivB64}:${tagB64}:${flipFirstByte(dataB64)}`,
      `${flipFirstByte(ivB64)}:${tagB64}:${dataB64}`,
      `${ivB64}:${flipFirstByte(tagB64)}:${dataB64}`,
    ];
    for (const tampered of tamperedCases) {
      let caught: unknown;
      try {
        decryptSecretWithKey(tampered, key);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(SecretDecryptionError);
      expect((caught as SecretDecryptionError).code).toBe('AUTH_FAILED');
      expect(String(caught)).not.toContain(rawSecret);
      expect(String(caught)).not.toContain(key.toString('hex'));
      expect(String(caught)).not.toContain(tampered);
    }

    // Truncated auth tag (12 bytes instead of 16 bytes), truncated IV (8 bytes), malformed envelopes -> MALFORMED_ENVELOPE
    const truncatedTagB64 = Buffer.from(tagB64, 'base64').subarray(0, 12).toString('base64');
    const truncatedIvB64 = Buffer.from(ivB64, 'base64').subarray(0, 8).toString('base64');
    const malformedCases = [
      `${ivB64}:${truncatedTagB64}:${dataB64}`,
      `${truncatedIvB64}:${tagB64}:${dataB64}`,
      `${ivB64}:${tagB64.slice(0, -4)}:${dataB64}`,
      '',
      'not-an-envelope',
      'a:b',
      'a:b:c:d',
      `!!!invalid!!!:${tagB64}:${dataB64}`,
      `${ivB64}:!!!invalid!!!:${dataB64}`,
      `${ivB64}:${tagB64}:!!!invalid!!!`,
    ];
    for (const malformed of malformedCases) {
      let caught: unknown;
      try {
        decryptSecretWithKey(malformed, key);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(SecretDecryptionError);
      expect((caught as SecretDecryptionError).code).toBe('MALFORMED_ENVELOPE');
      expect(String(caught)).not.toContain(rawSecret);
      expect(String(caught)).not.toContain(key.toString('hex'));
    }
  });

  it('fails closed on wrong master key or missing key file without leaking secrets', () => {
    const rawSecret = 'sk-wrong-key-secret-555';
    const dirA = fs.mkdtempSync(path.join(tmpDir, 'dir-a-'));
    const dirB = fs.mkdtempSync(path.join(tmpDir, 'dir-b-'));
    const emptyDir = fs.mkdtempSync(path.join(tmpDir, 'dir-empty-'));

    const payloadA = encryptSecret(rawSecret, dirA);
    // Ensure dirB has a different master key
    encryptSecret('other-secret', dirB);

    let wrongKeyErr: unknown;
    try {
      decryptSecret(payloadA, dirB);
    } catch (err) {
      wrongKeyErr = err;
    }
    expect(wrongKeyErr).toBeInstanceOf(SecretDecryptionError);
    expect((wrongKeyErr as SecretDecryptionError).code).toBe('AUTH_FAILED');
    expect(String(wrongKeyErr)).not.toContain(rawSecret);

    // Missing key file fails closed and does not silently create .secret.key
    let missingErr: unknown;
    try {
      decryptSecret(payloadA, emptyDir);
    } catch (err) {
      missingErr = err;
    }
    expect(missingErr).toBeInstanceOf(SecretDecryptionError);
    expect((missingErr as SecretDecryptionError).code).toBe('INVALID_KEY');
    expect(fs.existsSync(path.join(emptyDir, '.secret.key'))).toBe(false);
  });

  it('migrates StudioDatabase stored API keys safely across key rotations and preserves state on failure', () => {
    const rawSecret = 'sk-studio-db-rotation-secret-777';
    const db = new StudioDatabase(tmpDir);
    try {
      // Rotate when no API key is stored yet
      const initialKey = generateMasterKey();
      const emptyRotation = db.rotateMasterKey({ newKey: initialKey });
      expect(emptyRotation).toEqual({ rotated: true, hadStoredKey: false });
      expect(fs.readFileSync(path.join(tmpDir, '.secret.key'), 'utf8').trim()).toBe(initialKey.toString('hex'));

      // Store API key and verify encryption under initialKey
      db.updateAiSettings({ apiKey: rawSecret });
      const beforeCipher = db.getAiSettings().encryptedApiKey!;
      expect(beforeCipher).toBeTruthy();
      expect(decryptSecretWithKey(beforeCipher, initialKey)).toBe(rawSecret);

      // Failed rotation with wrong oldKey must throw SecretDecryptionError and leave DB + key file untouched
      const wrongOldKey = generateMasterKey();
      const candidateKey = generateMasterKey();
      expect(() => db.reencryptStoredApiKey(wrongOldKey, candidateKey)).toThrow(SecretDecryptionError);
      expect(db.getAiSettings().encryptedApiKey).toBe(beforeCipher);
      expect(fs.readFileSync(path.join(tmpDir, '.secret.key'), 'utf8').trim()).toBe(initialKey.toString('hex'));
      expect(db.getDecryptedUserApiKey()).toBe(rawSecret);

      // Successful auto-generated rotation via rotateMasterKey()
      const rotated = db.rotateMasterKey();
      expect(rotated).toEqual({ rotated: true, hadStoredKey: true });
      const afterCipher = db.getAiSettings().encryptedApiKey!;
      expect(afterCipher).not.toBe(beforeCipher);
      expect(db.getDecryptedUserApiKey()).toBe(rawSecret);

      // Old key cannot decrypt new DB ciphertext
      expect(() => decryptSecretWithKey(afterCipher, initialKey)).toThrow(SecretDecryptionError);

      // Explicit reencryptStoredApiKey() to a known target key
      const currentKeyHex = fs.readFileSync(path.join(tmpDir, '.secret.key'), 'utf8').trim();
      const explicitTargetKey = generateMasterKey();
      const explicitRes = db.reencryptStoredApiKey(currentKeyHex, explicitTargetKey);
      expect(explicitRes).toEqual({ rotated: true, hadStoredKey: true });
      expect(fs.readFileSync(path.join(tmpDir, '.secret.key'), 'utf8').trim()).toBe(explicitTargetKey.toString('hex'));
      expect(db.getDecryptedUserApiKey()).toBe(rawSecret);
    } finally {
      db.close();
    }

    // Reopen DB and verify decrypted key persists across restarts
    const reopened = new StudioDatabase(tmpDir);
    try {
      expect(reopened.getDecryptedUserApiKey()).toBe(rawSecret);

      // Tamper with stored ciphertext directly in SQLite
      const rawDb = new DatabaseSync(path.join(tmpDir, 'studio.sqlite'));
      try {
        const currentCipher = reopened.getAiSettings().encryptedApiKey!;
        const [ivB64, tagB64, dataB64] = currentCipher.split(':');
        const tamperedData = Buffer.from(dataB64, 'base64');
        tamperedData[0] ^= 0x01;
        rawDb
          .prepare('UPDATE ai_settings SET encrypted_api_key = ? WHERE id = 1')
          .run(`${ivB64}:${tagB64}:${tamperedData.toString('base64')}`);
      } finally {
        rawDb.close();
      }

      const keyBeforeTamperRotate = fs.readFileSync(path.join(tmpDir, '.secret.key'), 'utf8').trim();
      expect(() => reopened.rotateMasterKey()).toThrow(SecretDecryptionError);
      expect(fs.readFileSync(path.join(tmpDir, '.secret.key'), 'utf8').trim()).toBe(keyBeforeTamperRotate);
      expect(reopened.getDecryptedUserApiKey()).toBeNull();
    } finally {
      reopened.close();
    }
  });
});

describe('apps/server — Demo catalog idempotency & seed-demo-catalog CLI', () => {
  let tmpDir: string;
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
  const seedScriptPath = path.join(repoRoot, 'scripts/seed-demo-catalog.mjs');

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-demo-catalog-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('validates built-in DEMO_PACKS integrity and rejects unsafe URLs, missing slugs/SKUs, duplicates, and secrets/PII', () => {
    const ok = validateDemoCatalog(DEMO_PACKS);
    expect(ok.valid, JSON.stringify(ok.errors)).toBe(true);
    expect(ok.errors).toEqual([]);
    expect(ok.summary).toEqual({
      packCount: 3,
      productCount: 9,
      categoryCount: 9,
      collectionCount: 6,
      mediaUrlsChecked: 15,
    });

    for (const pack of Object.values(DEMO_PACKS)) {
      expect(pack.slug).toBeTruthy();
      expect(isSafeUrl(pack.posterUrl!)).toBe(true);
      expect(isSafeUrl(pack.videoUrl!)).toBe(true);
      for (const product of pack.products) {
        expect(product.sku.trim().length).toBeGreaterThan(0);
        expect(product.slug && product.slug.trim().length).toBeGreaterThan(0);
        expect(product.imageUrl && isSafeUrl(product.imageUrl)).toBe(true);
      }
    }

    // Reject unsafe image URLs, invalid slugs, and duplicate SKUs/categories/collections
    const mutatedPacks = structuredClone(Object.values(DEMO_PACKS));
    mutatedPacks[0].products[0].imageUrl = 'javascript:alert(1)';
    mutatedPacks[0].products[1].slug = 'Invalid Slug!';
    mutatedPacks[1].products[0].sku = mutatedPacks[0].products[1].sku.toLowerCase();
    mutatedPacks[1].categories = ['Essays', 'essays'];
    mutatedPacks[1].collections = ['reader-gifts', 'reader-gifts'];
    mutatedPacks[2].posterUrl = '/demo-media/../.secret.key';

    const invalid = validateDemoCatalog(mutatedPacks);
    expect(invalid.valid).toBe(false);
    const codes = new Set(invalid.errors.map((e) => e.code));
    expect(codes.has('UNSAFE_URL')).toBe(true);
    expect(codes.has('INVALID_SLUG')).toBe(true);
    expect(codes.has('DUPLICATE_PRODUCT_SKU')).toBe(true);
    expect(codes.has('DUPLICATE_CATEGORY')).toBe(true);
    expect(codes.has('DUPLICATE_COLLECTION')).toBe(true);

    // Reject empty SKU via schema validation
    const emptySkuPacks = structuredClone(Object.values(DEMO_PACKS));
    emptySkuPacks[0].products[2].sku = '   ';
    const emptySkuCheck = validateDemoCatalog(emptySkuPacks);
    expect(emptySkuCheck.valid).toBe(false);
    expect(emptySkuCheck.errors.some((e) => e.code === 'SCHEMA_INVALID' && e.path.endsWith('.sku'))).toBe(true);

    // Reject secrets and PII without leaking raw values in error messages
    const secretFixture = structuredClone(Object.values(DEMO_PACKS));
    const rawSecret = 'sk-demo-catalog-forbidden-99999';
    const rawEmail = 'customer@private.example';
    secretFixture[0].description = `Contact ${rawEmail} with token ${rawSecret}`;
    (secretFixture[1] as Record<string, unknown>).apiKey = rawSecret;

    const secretCheck = validateDemoCatalog(secretFixture);
    expect(secretCheck.valid).toBe(false);
    expect(secretCheck.errors.some((e) => e.code === 'SECRET_OR_PII_DETECTED')).toBe(true);
    expect(secretCheck.errors.some((e) => e.code === 'SECRET_OR_PII_KEY')).toBe(true);
    expect(JSON.stringify(secretCheck.errors)).not.toContain(rawSecret);
    expect(JSON.stringify(secretCheck.errors)).not.toContain(rawEmail);

    // Reject prototype pollution keys
    const polluted = JSON.parse('[{"__proto__":{"polluted":true}}]');
    const pollutedCheck = validateDemoCatalog(polluted);
    expect(pollutedCheck.valid).toBe(false);
    expect(pollutedCheck.errors[0].code).toBe('UNSAFE_OBJECT');
  });

  it('seeds SQLite demo catalog idempotently across repeated calls with zero duplicate products, categories, or collections', async () => {
    const sqlitePath = path.join(tmpDir, 'demo-catalog.sqlite');

    const first = await seedDemoCatalog({ sqlitePath });
    expect(first.ok).toBe(true);
    expect(first.mode).toBe('sqlite');
    expect(first.inserted).toEqual({ packs: 3, products: 9, categories: 9, collections: 6 });
    expect(first.skipped).toEqual({ packs: 0, products: 0, categories: 0, collections: 0 });
    expect(first.totals).toEqual({ packs: 3, products: 9, categories: 9, collections: 6 });

    const second = await seedDemoCatalog({ sqlitePath });
    expect(second.inserted).toEqual({ packs: 0, products: 0, categories: 0, collections: 0 });
    expect(second.skipped).toEqual({ packs: 3, products: 9, categories: 9, collections: 6 });
    expect(second.totals).toEqual({ packs: 3, products: 9, categories: 9, collections: 6 });

    const catalog = createDemoCatalog({ sqlitePath });
    try {
      const third = await catalog.seed();
      expect(third.inserted).toEqual({ packs: 0, products: 0, categories: 0, collections: 0 });
      expect(third.totals).toEqual({ packs: 3, products: 9, categories: 9, collections: 6 });

      const listed = await catalog.list();
      expect(listed).toHaveLength(3);
      expect(listed.map((p) => p.id)).toEqual(['books', 'outdoor', 'workspace']);
      expect(listed.flatMap((p) => p.products)).toHaveLength(9);
      expect(listed.flatMap((p) => p.categories ?? [])).toHaveLength(9);
      expect(listed.flatMap((p) => p.collections ?? [])).toHaveLength(6);
    } finally {
      await catalog.close();
    }

    // Invalid catalog throws DemoCatalogValidationError without mutating SQLite
    const badPacks = structuredClone(Object.values(DEMO_PACKS));
    badPacks[0].products[0].imageUrl = 'data:text/html;base64,PHNjcmlwdD4=';
    await expect(seedDemoCatalog({ sqlitePath, packs: badPacks })).rejects.toThrow(
      DemoCatalogValidationError,
    );
  });

  it('supports dry-run mode without disk mutation and idempotent PostgreSQL transactional seeding', async () => {
    const dryRunRes = await seedDemoCatalog({ dryRun: true });
    expect(dryRunRes.ok).toBe(true);
    expect(dryRunRes.mode).toBe('dry-run');
    expect(dryRunRes.inserted).toEqual({ packs: 0, products: 0, categories: 0, collections: 0 });
    expect(dryRunRes.totals).toEqual({ packs: 3, products: 9, categories: 9, collections: 6 });

    // Stateful SQL table store verifying PostgreSQL ON CONFLICT DO NOTHING idempotency
    const pgPacks = new Set<string>();
    const pgProducts = new Set<string>();
    const pgCategories = new Set<string>();
    const pgCollections = new Set<string>();
    const sqlLog: string[] = [];

    const pgClient: DemoCatalogPgClient = {
      async query<R = Record<string, unknown>>(text: string, values: unknown[] = []) {
        const sql = text.replace(/\s+/g, ' ').trim();
        sqlLog.push(sql);

        if (sql.startsWith('INSERT INTO templateforge_demo.packs')) {
          const id = String(values[0]);
          if (pgPacks.has(id)) return { rows: [] as R[], rowCount: 0 };
          pgPacks.add(id);
          return { rows: [{ id }] as unknown as R[], rowCount: 1 };
        }
        if (sql.startsWith('INSERT INTO templateforge_demo.products')) {
          const id = String(values[0]);
          if (pgProducts.has(id)) return { rows: [] as R[], rowCount: 0 };
          pgProducts.add(id);
          return { rows: [{ id }] as unknown as R[], rowCount: 1 };
        }
        if (sql.startsWith('INSERT INTO templateforge_demo.categories')) {
          const key = `${values[0]}::${values[1]}`;
          if (pgCategories.has(key)) return { rows: [] as R[], rowCount: 0 };
          pgCategories.add(key);
          return { rows: [{ name: values[1] }] as unknown as R[], rowCount: 1 };
        }
        if (sql.startsWith('INSERT INTO templateforge_demo.collections')) {
          const key = `${values[0]}::${values[1]}`;
          if (pgCollections.has(key)) return { rows: [] as R[], rowCount: 0 };
          pgCollections.add(key);
          return { rows: [{ slug: values[1] }] as unknown as R[], rowCount: 1 };
        }
        if (sql.includes('FROM templateforge_demo.packs')) {
          return { rows: [{ count: pgPacks.size }] as unknown as R[], rowCount: 1 };
        }
        if (sql.includes('FROM templateforge_demo.products')) {
          return { rows: [{ count: pgProducts.size }] as unknown as R[], rowCount: 1 };
        }
        if (sql.includes('FROM templateforge_demo.categories')) {
          return { rows: [{ count: pgCategories.size }] as unknown as R[], rowCount: 1 };
        }
        if (sql.includes('FROM templateforge_demo.collections')) {
          return { rows: [{ count: pgCollections.size }] as unknown as R[], rowCount: 1 };
        }
        return { rows: [] as R[], rowCount: 0 };
      },
    };

    const pgFirst = await seedDemoCatalog({ pgClient });
    expect(pgFirst.mode).toBe('postgres');
    expect(pgFirst.inserted).toEqual({ packs: 3, products: 9, categories: 9, collections: 6 });
    expect(pgFirst.totals).toEqual({ packs: 3, products: 9, categories: 9, collections: 6 });

    const pgSecond = await seedDemoCatalog({ pgClient });
    expect(pgSecond.inserted).toEqual({ packs: 0, products: 0, categories: 0, collections: 0 });
    expect(pgSecond.skipped).toEqual({ packs: 3, products: 9, categories: 9, collections: 6 });
    expect(pgSecond.totals).toEqual({ packs: 3, products: 9, categories: 9, collections: 6 });
    expect(sqlLog).toContain('BEGIN');
    expect(sqlLog).toContain('COMMIT');
  });

  it('executes scripts/seed-demo-catalog.mjs --verify and --dry-run without mutating disk or leaking credentials', () => {
    const fakeSecretDbUrl = 'postgres://demo:never-log-this-secret@127.0.0.1:5432/demo';
    const env = { ...process.env, DEMO_DATABASE_URL: fakeSecretDbUrl, DATABASE_URL: '' };

    const verifyStdout = execFileSync(process.execPath, [seedScriptPath, '--verify', '--json'], {
      cwd: tmpDir,
      env,
      encoding: 'utf8',
    });
    expect(verifyStdout).not.toContain('never-log-this-secret');
    const verifyReport = JSON.parse(verifyStdout);
    expect(verifyReport).toMatchObject({
      ok: true,
      mode: 'verify',
      mutated: false,
      summary: {
        packCount: 3,
        productCount: 9,
        categoryCount: 9,
        collectionCount: 6,
        mediaUrlsChecked: 15,
      },
    });

    const dryRunStdout = execFileSync(process.execPath, [seedScriptPath, '--dry-run', '--json'], {
      cwd: tmpDir,
      env,
      encoding: 'utf8',
    });
    expect(dryRunStdout).not.toContain('never-log-this-secret');
    const dryRunReport = JSON.parse(dryRunStdout);
    expect(dryRunReport).toMatchObject({
      ok: true,
      mode: 'dry-run',
      mutated: false,
      plan: {
        databaseConfigured: true,
      },
    });
    expect(dryRunReport.plan.packs).toHaveLength(3);

    // Confirm zero files were written inside tmpDir
    expect(fs.readdirSync(tmpDir)).toEqual([]);
  });
});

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
