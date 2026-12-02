import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  type MasterKeyInput,
  decryptSecret,
  encryptSecret,
  generateMasterKey,
  loadMasterKey,
  normalizeMasterKey,
  rotateEncryptionKey,
  writeMasterKey,
} from './crypto.js';

export interface AiSettingsRecord {
  encryptedApiKey: string | null;
  model: string;
  baseUrl: string;
  enabled: boolean;
  dailyRequestLimit: number;
  useEnvFallback: boolean;
  updatedAt: string;
}

export interface AiRequestHistoryItem {
  id: string;
  createdAt: string;
  dateKey: string;
  prompt: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  reasoningTokens: number;
  cachedTokens: number;
  status: 'ok' | 'rejected' | 'error';
  commandCount: number;
  errorMessage: string | null;
}

export interface StoredProjectRecord {
  id: string;
  name: string;
  schemaJson: string;
  updatedAt: string;
}

export const DEFAULT_AI_HISTORY_LIMIT = 20;
export const MIN_AI_HISTORY_LIMIT = 1;
export const MAX_AI_HISTORY_LIMIT = 100;

export function clampAiHistoryPagination(
  limit?: unknown,
  offset?: unknown,
): { limit: number; offset: number } {
  let clampedLimit = DEFAULT_AI_HISTORY_LIMIT;
  if (limit !== undefined && limit !== null && String(limit).trim() !== '') {
    const parsed = typeof limit === 'number' ? limit : Number(limit);
    if (Number.isFinite(parsed)) {
      clampedLimit = Math.min(
        MAX_AI_HISTORY_LIMIT,
        Math.max(MIN_AI_HISTORY_LIMIT, Math.trunc(parsed)),
      );
    }
  }

  let clampedOffset = 0;
  if (offset !== undefined && offset !== null && String(offset).trim() !== '') {
    const parsed = typeof offset === 'number' ? offset : Number(offset);
    if (Number.isFinite(parsed)) {
      clampedOffset = Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, Math.trunc(parsed)));
    }
  }

  return { limit: clampedLimit, offset: clampedOffset };
}

export class StudioDatabase {
  private db: DatabaseSync;
  private dataDir: string;

  private defaultModel: string;
  private defaultBaseUrl: string;

  constructor(dataDir: string, defaults: { defaultModel?: string; defaultBaseUrl?: string } = {}) {
    this.dataDir = dataDir;
    this.defaultModel = defaults.defaultModel?.trim() || 'deepseek-chat';
    this.defaultBaseUrl = defaults.defaultBaseUrl?.trim() || 'https://api.deepseek.com';
    fs.mkdirSync(dataDir, { recursive: true });
    const dbPath = path.join(dataDir, 'studio.sqlite');
    this.db = new DatabaseSync(dbPath);
    this.init();
  }

  private init(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS ai_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        encrypted_api_key TEXT,
        model TEXT NOT NULL DEFAULT 'deepseek-chat',
        base_url TEXT NOT NULL DEFAULT 'https://api.deepseek.com',
        enabled INTEGER NOT NULL DEFAULT 1,
        daily_limit INTEGER NOT NULL DEFAULT 100,
        use_env_fallback INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS ai_requests (
        id TEXT PRIMARY KEY,
        created_at TEXT NOT NULL,
        date_key TEXT NOT NULL,
        prompt TEXT NOT NULL,
        model TEXT NOT NULL,
        prompt_tokens INTEGER NOT NULL DEFAULT 0,
        completion_tokens INTEGER NOT NULL DEFAULT 0,
        total_tokens INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL,
        command_count INTEGER NOT NULL DEFAULT 0,
        error_message TEXT
      );

      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        schema_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);

    const aiCols = (this.db.prepare('PRAGMA table_info(ai_requests)').all() as Array<{ name: string }>).map((c) => c.name);
    if (!aiCols.includes('reasoning_tokens')) {
      this.db.exec('ALTER TABLE ai_requests ADD COLUMN reasoning_tokens INTEGER NOT NULL DEFAULT 0');
    }
    if (!aiCols.includes('cached_tokens')) {
      this.db.exec('ALTER TABLE ai_requests ADD COLUMN cached_tokens INTEGER NOT NULL DEFAULT 0');
    }

    const existing = this.db.prepare('SELECT id FROM ai_settings WHERE id = 1').get();
    if (!existing) {
      this.db
        .prepare(
          `INSERT INTO ai_settings (id, encrypted_api_key, model, base_url, enabled, daily_limit, use_env_fallback, updated_at)
           VALUES (1, NULL, ?, ?, 1, 100, 1, ?)`,
        )
        .run(this.defaultModel, this.defaultBaseUrl, new Date().toISOString());
    }
  }

  close(): void {
    this.db.close();
  }

  getAiSettings(): AiSettingsRecord {
    const row = this.db
      .prepare(
        `SELECT encrypted_api_key, model, base_url, enabled, daily_limit, use_env_fallback, updated_at
         FROM ai_settings WHERE id = 1`,
      )
      .get() as Record<string, unknown>;

    return {
      encryptedApiKey: (row.encrypted_api_key as string | null) ?? null,
      model: String(row.model || 'deepseek-chat'),
      baseUrl: String(row.base_url || 'https://api.deepseek.com'),
      enabled: Boolean(row.enabled),
      dailyRequestLimit: Number(row.daily_limit ?? 100),
      useEnvFallback: Boolean(row.use_env_fallback),
      updatedAt: String(row.updated_at || ''),
    };
  }

  updateAiSettings(patch: {
    apiKey?: string;
    clearApiKey?: boolean;
    model?: string;
    baseUrl?: string;
    enabled?: boolean;
    dailyRequestLimit?: number;
    useEnvFallback?: boolean;
  }): AiSettingsRecord {
    const curr = this.getAiSettings();
    let encryptedApiKey = curr.encryptedApiKey;
    if (patch.clearApiKey) {
      encryptedApiKey = null;
    } else if (patch.apiKey !== undefined && patch.apiKey.trim()) {
      encryptedApiKey = encryptSecret(patch.apiKey.trim(), this.dataDir);
    }

    const next = {
      encryptedApiKey,
      model: patch.model !== undefined ? patch.model.trim() : curr.model,
      baseUrl:
        patch.baseUrl !== undefined
          ? patch.baseUrl.trim().replace(/\/+$/, '')
          : curr.baseUrl,
      enabled: patch.enabled !== undefined ? patch.enabled : curr.enabled,
      dailyRequestLimit:
        patch.dailyRequestLimit !== undefined ? patch.dailyRequestLimit : curr.dailyRequestLimit,
      useEnvFallback:
        patch.useEnvFallback !== undefined ? patch.useEnvFallback : curr.useEnvFallback,
      updatedAt: new Date().toISOString(),
    };

    this.db
      .prepare(
        `UPDATE ai_settings
         SET encrypted_api_key = ?, model = ?, base_url = ?, enabled = ?, daily_limit = ?, use_env_fallback = ?, updated_at = ?
         WHERE id = 1`,
      )
      .run(
        next.encryptedApiKey,
        next.model,
        next.baseUrl,
        next.enabled ? 1 : 0,
        next.dailyRequestLimit,
        next.useEnvFallback ? 1 : 0,
        next.updatedAt,
      );

    return this.getAiSettings();
  }

  getDecryptedUserApiKey(): string | null {
    const settings = this.getAiSettings();
    if (!settings.encryptedApiKey) return null;
    try {
      return decryptSecret(settings.encryptedApiKey, this.dataDir);
    } catch {
      return null;
    }
  }

  rotateMasterKey(options: {
    oldKey?: MasterKeyInput;
    newKey?: MasterKeyInput;
    persistKeyFile?: boolean;
  } = {}): { rotated: boolean; hadStoredKey: boolean } {
    const newKeyBuf =
      options.newKey !== undefined ? normalizeMasterKey(options.newKey) : generateMasterKey();
    const explicitOldKeyBuf =
      options.oldKey !== undefined ? normalizeMasterKey(options.oldKey) : undefined;
    const persistKeyFile = options.persistKeyFile !== false;

    const settings = this.getAiSettings();
    const hadStoredKey = settings.encryptedApiKey !== null;

    if (!hadStoredKey) {
      if (persistKeyFile) {
        writeMasterKey(this.dataDir, newKeyBuf);
      }
      return { rotated: true, hadStoredKey: false };
    }

    const oldKeyBuf = explicitOldKeyBuf ?? loadMasterKey(this.dataDir);
    const rotatedCipher = rotateEncryptionKey(oldKeyBuf, newKeyBuf, settings.encryptedApiKey!);
    const updatedAt = new Date().toISOString();

    let wroteKeyFile = false;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db
        .prepare('UPDATE ai_settings SET encrypted_api_key = ?, updated_at = ? WHERE id = 1')
        .run(rotatedCipher, updatedAt);
      if (persistKeyFile) {
        writeMasterKey(this.dataDir, newKeyBuf);
        wroteKeyFile = true;
      }
      this.db.exec('COMMIT');
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // Ignore rollback errors if transaction already closed
      }
      if (wroteKeyFile) {
        try {
          writeMasterKey(this.dataDir, oldKeyBuf);
        } catch {
          // Best-effort restore of previous key file
        }
      }
      throw err;
    }

    return { rotated: true, hadStoredKey: true };
  }

  reencryptStoredApiKey(
    oldKey: MasterKeyInput,
    newKey: MasterKeyInput,
    options: { persistKeyFile?: boolean } = {},
  ): { rotated: boolean; hadStoredKey: boolean } {
    return this.rotateMasterKey({
      oldKey,
      newKey,
      persistKeyFile: options.persistKeyFile,
    });
  }

  recordAiRequest(item: Omit<AiRequestHistoryItem, 'dateKey'>): void {
    const dateKey = item.createdAt.slice(0, 10);
    this.db
      .prepare(
        `INSERT INTO ai_requests (id, created_at, date_key, prompt, model, prompt_tokens, completion_tokens, total_tokens, reasoning_tokens, cached_tokens, status, command_count, error_message)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        item.id,
        item.createdAt,
        dateKey,
        item.prompt,
        item.model,
        item.promptTokens,
        item.completionTokens,
        item.totalTokens,
        item.reasoningTokens ?? 0,
        item.cachedTokens ?? 0,
        item.status,
        item.commandCount,
        item.errorMessage,
      );
  }

  getRequestsTodayCount(dateKey = new Date().toISOString().slice(0, 10)): number {
    const row = this.db
      .prepare("SELECT COUNT(*) AS cnt FROM ai_requests WHERE date_key = ? AND status != 'error'")
      .get(dateKey) as { cnt: number };
    return Number(row?.cnt ?? 0);
  }

  getAiUsageSummary(): {
    requests: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    reasoningTokens: number;
    cachedTokens: number;
  } {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS requests,
                COALESCE(SUM(prompt_tokens), 0) AS promptTokens,
                COALESCE(SUM(completion_tokens), 0) AS completionTokens,
                COALESCE(SUM(total_tokens), 0) AS totalTokens,
                COALESCE(SUM(reasoning_tokens), 0) AS reasoningTokens,
                COALESCE(SUM(cached_tokens), 0) AS cachedTokens
         FROM ai_requests`,
      )
      .get() as Record<string, number>;
    return {
      requests: Number(row.requests ?? 0),
      promptTokens: Number(row.promptTokens ?? 0),
      completionTokens: Number(row.completionTokens ?? 0),
      totalTokens: Number(row.totalTokens ?? 0),
      reasoningTokens: Number(row.reasoningTokens ?? 0),
      cachedTokens: Number(row.cachedTokens ?? 0),
    };
  }

  listAiHistory(limit: number = DEFAULT_AI_HISTORY_LIMIT, offset = 0): AiRequestHistoryItem[] {
    const bounds = clampAiHistoryPagination(limit, offset);
    const rows = this.db
      .prepare(
        `SELECT id, created_at, date_key, prompt, model, prompt_tokens, completion_tokens, total_tokens, reasoning_tokens, cached_tokens, status, command_count, error_message
         FROM ai_requests ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?`,
      )
      .all(bounds.limit, bounds.offset) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      createdAt: String(r.created_at),
      dateKey: String(r.date_key),
      prompt: String(r.prompt),
      model: String(r.model),
      promptTokens: Number(r.prompt_tokens ?? 0),
      completionTokens: Number(r.completion_tokens ?? 0),
      totalTokens: Number(r.total_tokens ?? 0),
      reasoningTokens: Number(r.reasoning_tokens ?? 0),
      cachedTokens: Number(r.cached_tokens ?? 0),
      status: String(r.status) as 'ok' | 'rejected' | 'error',
      commandCount: Number(r.command_count ?? 0),
      errorMessage: r.error_message ? String(r.error_message) : null,
    }));
  }

  listProjects(): Array<{ id: string; name: string; updatedAt: string }> {
    const rows = this.db
      .prepare('SELECT id, name, updated_at FROM projects ORDER BY updated_at DESC')
      .all() as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      updatedAt: String(r.updated_at),
    }));
  }

  getProject(id: string): StoredProjectRecord | null {
    const row = this.db
      .prepare('SELECT id, name, schema_json, updated_at FROM projects WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      name: String(row.name),
      schemaJson: String(row.schema_json),
      updatedAt: String(row.updated_at),
    };
  }

  saveProject(id: string, name: string, schemaJson: string): void {
    const updatedAt = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO projects (id, name, schema_json, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, schema_json = excluded.schema_json, updated_at = excluded.updated_at`,
      )
      .run(id, name, schemaJson, updatedAt);
  }

  deleteProject(id: string): boolean {
    const info = this.db.prepare('DELETE FROM projects WHERE id = ?').run(id);
    return Number(info.changes ?? 0) > 0;
  }
}
