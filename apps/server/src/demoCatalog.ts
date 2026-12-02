import { DatabaseSync } from 'node:sqlite';
import pg, { Pool } from 'pg';
import {
  DEMO_PACKS,
  DemoPackSchema,
  isSafeDemoMediaUrl,
  normalizeDemoPack,
  validateDemoCatalog,
  type DemoCatalogValidationIssue,
  type DemoCatalogValidationResult,
  type DemoPack,
} from '@templateforge/core';

export interface DemoCatalogPgClient {
  query<R = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: R[]; rowCount?: number | null }>;
}

export interface SeedDemoCatalogCounts {
  packs: number;
  products: number;
  categories: number;
  collections: number;
}

export interface SeedDemoCatalogOptions {
  /** Demo packs to validate and seed (defaults to Object.values(DEMO_PACKS)). */
  packs?: unknown;
  /** PostgreSQL connection string (opens and closes a temporary pg.Client). */
  connectionString?: string;
  /** Existing PostgreSQL client or pool implementing query(). */
  pgClient?: DemoCatalogPgClient;
  /** SQLite file path or ':memory:' for local transactional seeding. */
  sqlitePath?: string;
  /** Existing node:sqlite DatabaseSync instance (not closed by seedDemoCatalog). */
  sqliteDb?: DatabaseSync;
  /** Validate and compute seed plan without mutating disk or database. */
  dryRun?: boolean;
}

export interface SeedDemoCatalogResult {
  ok: true;
  mode: 'dry-run' | 'postgres' | 'sqlite';
  validation: DemoCatalogValidationResult;
  inserted: SeedDemoCatalogCounts;
  skipped: SeedDemoCatalogCounts;
  totals: SeedDemoCatalogCounts;
}

export class DemoCatalogValidationError extends Error {
  readonly code = 'DEMO_CATALOG_INVALID';
  readonly errors: DemoCatalogValidationIssue[];
  readonly validation: DemoCatalogValidationResult;

  constructor(validation: DemoCatalogValidationResult) {
    const summaryText = validation.errors
      .slice(0, 5)
      .map((issue) => `${issue.path} [${issue.code}]: ${issue.message}`)
      .join('; ');
    super(`Demo catalog validation failed (${validation.errors.length} issue(s)): ${summaryText}`);
    this.name = 'DemoCatalogValidationError';
    this.errors = validation.errors;
    this.validation = validation;
  }
}

export type DemoCatalogOptions =
  | string
  | undefined
  | {
      connectionString?: string;
      sqliteDb?: DatabaseSync;
      sqlitePath?: string;
    };

function emptyCounts(): SeedDemoCatalogCounts {
  return { packs: 0, products: 0, categories: 0, collections: 0 };
}

function summarizePacks(packs: DemoPack[]): SeedDemoCatalogCounts {
  return packs.reduce<SeedDemoCatalogCounts>(
    (acc, pack) => {
      acc.packs += 1;
      acc.products += pack.products.length;
      acc.categories += (pack.categories ?? []).length;
      acc.collections += (pack.collections ?? []).length;
      return acc;
    },
    emptyCounts(),
  );
}

function resolveNormalizedPacks(rawInput: unknown): {
  packs: DemoPack[];
  validation: DemoCatalogValidationResult;
} {
  const source = rawInput === undefined ? Object.values(DEMO_PACKS) : rawInput;
  const validation = validateDemoCatalog(source);
  if (!validation.valid) {
    throw new DemoCatalogValidationError(validation);
  }
  const rawList = Array.isArray(source)
    ? (source as DemoPack[])
    : Object.values(source as Record<string, DemoPack>);
  const packs = rawList.map((pack) => normalizeDemoPack(DemoPackSchema.parse(pack)));
  return { packs, validation };
}

function ensureSqliteDemoSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS demo_packs (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      headline TEXT NOT NULL,
      subtitle TEXT NOT NULL,
      poster_key TEXT NOT NULL,
      video_key TEXT NOT NULL,
      content TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS demo_products (
      id TEXT PRIMARY KEY,
      pack_id TEXT NOT NULL REFERENCES demo_packs(id) ON DELETE CASCADE,
      sku TEXT NOT NULL UNIQUE,
      slug TEXT NOT NULL,
      name TEXT NOT NULL,
      price REAL NOT NULL,
      stock INTEGER NOT NULL,
      description TEXT NOT NULL,
      image_url TEXT NOT NULL,
      UNIQUE(pack_id, slug)
    );
    CREATE TABLE IF NOT EXISTS demo_categories (
      pack_id TEXT NOT NULL REFERENCES demo_packs(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      PRIMARY KEY (pack_id, name)
    );
    CREATE TABLE IF NOT EXISTS demo_collections (
      pack_id TEXT NOT NULL REFERENCES demo_packs(id) ON DELETE CASCADE,
      slug TEXT NOT NULL,
      PRIMARY KEY (pack_id, slug)
    );
  `);
}

function seedSqlite(
  db: DatabaseSync,
  packs: DemoPack[],
  validation: DemoCatalogValidationResult,
): SeedDemoCatalogResult {
  ensureSqliteDemoSchema(db);

  const inserted = emptyCounts();
  const skipped = emptyCounts();

  const insertPack = db.prepare(`
    INSERT INTO demo_packs (id, slug, name, description, headline, subtitle, poster_key, video_key, content)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (id) DO NOTHING
  `);
  const insertProduct = db.prepare(`
    INSERT INTO demo_products (id, pack_id, sku, slug, name, price, stock, description, image_url)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (id) DO NOTHING
  `);
  const insertCategory = db.prepare(`
    INSERT INTO demo_categories (pack_id, name)
    VALUES (?, ?)
    ON CONFLICT (pack_id, name) DO NOTHING
  `);
  const insertCollection = db.prepare(`
    INSERT INTO demo_collections (pack_id, slug)
    VALUES (?, ?)
    ON CONFLICT (pack_id, slug) DO NOTHING
  `);

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const pack of packs) {
      const posterKey = `demo-media/${pack.id}.jpg`;
      const videoKey = `demo-media/${pack.id}.mp4`;
      const packRes = insertPack.run(
        pack.id,
        pack.slug ?? pack.id,
        pack.name,
        pack.description,
        pack.headline,
        pack.subtitle,
        posterKey,
        videoKey,
        JSON.stringify(pack),
      );
      if (Number(packRes.changes) > 0) inserted.packs += 1;
      else skipped.packs += 1;

      for (const product of pack.products) {
        const prodRes = insertProduct.run(
          product.id,
          pack.id,
          product.sku,
          product.slug ?? product.id,
          product.name,
          product.price,
          product.stock,
          product.description,
          product.imageUrl ?? `/demo-media/${pack.id}.jpg`,
        );
        if (Number(prodRes.changes) > 0) inserted.products += 1;
        else skipped.products += 1;
      }

      for (const category of pack.categories ?? []) {
        const catRes = insertCategory.run(pack.id, category);
        if (Number(catRes.changes) > 0) inserted.categories += 1;
        else skipped.categories += 1;
      }

      for (const collection of pack.collections ?? []) {
        const colRes = insertCollection.run(pack.id, collection);
        if (Number(colRes.changes) > 0) inserted.collections += 1;
        else skipped.collections += 1;
      }
    }
    db.exec('COMMIT');
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // Ignore rollback failure if transaction already aborted
    }
    throw error;
  }

  const countTable = (table: string): number => {
    const row = db.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number };
    return Number(row.count);
  };

  return {
    ok: true,
    mode: 'sqlite',
    validation,
    inserted,
    skipped,
    totals: {
      packs: countTable('demo_packs'),
      products: countTable('demo_products'),
      categories: countTable('demo_categories'),
      collections: countTable('demo_collections'),
    },
  };
}

async function seedPostgres(
  client: DemoCatalogPgClient,
  packs: DemoPack[],
  validation: DemoCatalogValidationResult,
): Promise<SeedDemoCatalogResult> {
  const inserted = emptyCounts();
  const skipped = emptyCounts();

  await client.query('BEGIN');
  try {
    await client.query('CREATE SCHEMA IF NOT EXISTS templateforge_demo');
    await client.query(`
      CREATE TABLE IF NOT EXISTS templateforge_demo.packs (
        id text PRIMARY KEY,
        content jsonb NOT NULL,
        poster_key text NOT NULL,
        video_key text NOT NULL
      )
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS templateforge_demo.products (
        id text PRIMARY KEY,
        pack_id text NOT NULL REFERENCES templateforge_demo.packs(id) ON DELETE CASCADE,
        sku text NOT NULL UNIQUE,
        slug text NOT NULL,
        name text NOT NULL,
        price double precision NOT NULL,
        stock integer NOT NULL,
        description text NOT NULL,
        image_url text NOT NULL,
        UNIQUE(pack_id, slug)
      )
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS templateforge_demo.categories (
        pack_id text NOT NULL REFERENCES templateforge_demo.packs(id) ON DELETE CASCADE,
        name text NOT NULL,
        PRIMARY KEY (pack_id, name)
      )
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS templateforge_demo.collections (
        pack_id text NOT NULL REFERENCES templateforge_demo.packs(id) ON DELETE CASCADE,
        slug text NOT NULL,
        PRIMARY KEY (pack_id, slug)
      )
    `);

    for (const pack of packs) {
      const packRes = await client.query<{ id: string }>(
        `
          INSERT INTO templateforge_demo.packs (id, content, poster_key, video_key)
          VALUES ($1, $2, $3, $4)
          ON CONFLICT (id) DO NOTHING
          RETURNING id
        `,
        [pack.id, JSON.stringify(pack), `demo-media/${pack.id}.jpg`, `demo-media/${pack.id}.mp4`],
      );
      if ((packRes.rowCount ?? packRes.rows.length) > 0) inserted.packs += 1;
      else skipped.packs += 1;

      for (const product of pack.products) {
        const prodRes = await client.query<{ id: string }>(
          `
            INSERT INTO templateforge_demo.products (id, pack_id, sku, slug, name, price, stock, description, image_url)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
            ON CONFLICT (id) DO NOTHING
            RETURNING id
          `,
          [
            product.id,
            pack.id,
            product.sku,
            product.slug ?? product.id,
            product.name,
            product.price,
            product.stock,
            product.description,
            product.imageUrl ?? `/demo-media/${pack.id}.jpg`,
          ],
        );
        if ((prodRes.rowCount ?? prodRes.rows.length) > 0) inserted.products += 1;
        else skipped.products += 1;
      }

      for (const category of pack.categories ?? []) {
        const catRes = await client.query<{ name: string }>(
          `
            INSERT INTO templateforge_demo.categories (pack_id, name)
            VALUES ($1, $2)
            ON CONFLICT (pack_id, name) DO NOTHING
            RETURNING name
          `,
          [pack.id, category],
        );
        if ((catRes.rowCount ?? catRes.rows.length) > 0) inserted.categories += 1;
        else skipped.categories += 1;
      }

      for (const collection of pack.collections ?? []) {
        const colRes = await client.query<{ slug: string }>(
          `
            INSERT INTO templateforge_demo.collections (pack_id, slug)
            VALUES ($1, $2)
            ON CONFLICT (pack_id, slug) DO NOTHING
            RETURNING slug
          `,
          [pack.id, collection],
        );
        if ((colRes.rowCount ?? colRes.rows.length) > 0) inserted.collections += 1;
        else skipped.collections += 1;
      }
    }

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }

  const countPg = async (table: string): Promise<number> => {
    const res = await client.query<{ count: string | number }>(
      `SELECT COUNT(*)::int AS count FROM templateforge_demo.${table}`,
    );
    return Number(res.rows[0]?.count ?? 0);
  };

  return {
    ok: true,
    mode: 'postgres',
    validation,
    inserted,
    skipped,
    totals: {
      packs: await countPg('packs'),
      products: await countPg('products'),
      categories: await countPg('categories'),
      collections: await countPg('collections'),
    },
  };
}

export async function seedDemoCatalog(
  options: SeedDemoCatalogOptions = {},
): Promise<SeedDemoCatalogResult> {
  const { packs, validation } = resolveNormalizedPacks(options.packs);

  if (options.dryRun) {
    const totals = summarizePacks(packs);
    return {
      ok: true,
      mode: 'dry-run',
      validation,
      inserted: emptyCounts(),
      skipped: emptyCounts(),
      totals,
    };
  }

  if (options.sqliteDb) {
    return seedSqlite(options.sqliteDb, packs, validation);
  }

  if (options.sqlitePath) {
    const db = new DatabaseSync(options.sqlitePath);
    try {
      return seedSqlite(db, packs, validation);
    } finally {
      db.close();
    }
  }

  if (options.pgClient) {
    return seedPostgres(options.pgClient, packs, validation);
  }

  if (options.connectionString) {
    const client = new pg.Client({
      connectionString: options.connectionString,
      connectionTimeoutMillis: 4000,
    });
    await client.connect();
    try {
      return await seedPostgres(client, packs, validation);
    } finally {
      await client.end();
    }
  }

  throw new Error(
    'seedDemoCatalog requires connectionString, pgClient, sqliteDb, sqlitePath, or dryRun: true.',
  );
}

function validateStorageKeys(packId: string, rowId: string, posterKey: string, videoKey: string): void {
  const expectedPoster = `demo-media/${packId}.jpg`;
  const expectedVideo = `demo-media/${packId}.mp4`;
  if (
    rowId !== packId ||
    posterKey !== expectedPoster ||
    videoKey !== expectedVideo ||
    !isSafeDemoMediaUrl(`/${posterKey}`) ||
    !isSafeDemoMediaUrl(`/${videoKey}`)
  ) {
    throw new Error(`Invalid demo storage keys for ${packId}`);
  }
}

export function createDemoCatalog(options?: DemoCatalogOptions) {
  const normalized = typeof options === 'string' || options === undefined
    ? { connectionString: options }
    : options;

  const pool = normalized.connectionString
    ? new Pool({ connectionString: normalized.connectionString, connectionTimeoutMillis: 4000 })
    : undefined;
  const ownedSqliteDb = !normalized.sqliteDb && normalized.sqlitePath
    ? new DatabaseSync(normalized.sqlitePath)
    : undefined;
  const sqliteDb = normalized.sqliteDb ?? ownedSqliteDb;

  return {
    async list(): Promise<DemoPack[]> {
      if (sqliteDb) {
        ensureSqliteDemoSchema(sqliteDb);
        const packRows = sqliteDb
          .prepare('SELECT id, content, poster_key, video_key FROM demo_packs ORDER BY id')
          .all() as Array<{ id: string; content: string; poster_key: string; video_key: string }>;

        const productStmt = sqliteDb.prepare(
          'SELECT id, sku, slug, name, price, stock, description, image_url FROM demo_products WHERE pack_id = ? ORDER BY rowid',
        );
        const categoryStmt = sqliteDb.prepare(
          'SELECT name FROM demo_categories WHERE pack_id = ? ORDER BY rowid',
        );
        const collectionStmt = sqliteDb.prepare(
          'SELECT slug FROM demo_collections WHERE pack_id = ? ORDER BY rowid',
        );

        return packRows.map((row) => {
          const parsedContent = JSON.parse(row.content);
          const basePack = DemoPackSchema.parse(parsedContent);
          validateStorageKeys(basePack.id, row.id, row.poster_key, row.video_key);

          const products = (productStmt.all(row.id) as Array<{
            id: string;
            sku: string;
            slug: string;
            name: string;
            price: number;
            stock: number;
            description: string;
            image_url: string;
          }>).map((p) => ({
            id: p.id,
            sku: p.sku,
            slug: p.slug,
            name: p.name,
            price: p.price,
            stock: p.stock,
            description: p.description,
            imageUrl: p.image_url,
          }));
          const categories = (categoryStmt.all(row.id) as Array<{ name: string }>).map((c) => c.name);
          const collections = (collectionStmt.all(row.id) as Array<{ slug: string }>).map((c) => c.slug);

          return DemoPackSchema.parse({
            ...basePack,
            categories,
            collections,
            products: products.length > 0 ? products : basePack.products,
          });
        });
      }

      if (!pool) {
        return Object.values(DEMO_PACKS).map((pack) => structuredClone(pack));
      }

      const { rows } = await pool.query(
        'SELECT id, content, poster_key, video_key FROM templateforge_demo.packs ORDER BY id',
      );
      return rows.map((row) => {
        const pack = DemoPackSchema.parse(row.content);
        validateStorageKeys(pack.id, String(row.id), String(row.poster_key), String(row.video_key));
        return pack;
      });
    },
    async seed(
      seedOptions: Omit<
        SeedDemoCatalogOptions,
        'connectionString' | 'pgClient' | 'sqliteDb' | 'sqlitePath'
      > = {},
    ): Promise<SeedDemoCatalogResult> {
      if (sqliteDb) {
        return seedDemoCatalog({ ...seedOptions, sqliteDb });
      }
      if (pool) {
        return seedDemoCatalog({ ...seedOptions, pgClient: pool });
      }
      return seedDemoCatalog({ ...seedOptions, dryRun: true });
    },
    async close(): Promise<void> {
      await pool?.end();
      ownedSqliteDb?.close();
    },
  };
}
