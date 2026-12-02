#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import {
  DEMO_PACKS,
  isSafeUrl,
  normalizeDemoPack,
  validateDemoCatalog,
} from '@templateforge/core';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEMO_MEDIA_DIR = path.resolve(__dirname, '../apps/studio/public/demo-media');

const USAGE = `Usage: node scripts/seed-demo-catalog.mjs [options]

Options:
  --verify    Validate demo catalog schema, slugs/SKUs, safe image URLs, and zero secrets/PII without mutating disk or DB
  --dry-run   Validate catalog and print the idempotent seed plan without mutating disk or connecting to PostgreSQL
  --json      Emit machine-readable JSON output
  -h, --help  Show this help message
`;

export function parseSeedArgs(argv) {
  const flags = {
    verify: false,
    dryRun: false,
    json: false,
    help: false,
  };
  const unknown = [];

  for (const arg of argv) {
    switch (arg) {
      case '--verify':
        flags.verify = true;
        break;
      case '--dry-run':
        flags.dryRun = true;
        break;
      case '--json':
        flags.json = true;
        break;
      case '-h':
      case '--help':
        flags.help = true;
        break;
      default:
        unknown.push(arg);
        break;
    }
  }

  return { flags, unknown };
}

export function verifyDemoCatalogAssets(packsInput = Object.values(DEMO_PACKS), options = {}) {
  const checkMediaFiles = options.checkMediaFiles ?? true;
  const mediaDir = options.mediaDir ?? DEMO_MEDIA_DIR;
  const validation = validateDemoCatalog(packsInput);
  const errors = [...validation.errors];

  const rawPacks = Array.isArray(packsInput)
    ? packsInput
    : (packsInput && typeof packsInput === 'object' ? Object.values(packsInput) : []);

  const normalizedPacks = validation.valid
    ? rawPacks.map((pack) => normalizeDemoPack(pack))
    : [];

  if (validation.valid) {
    for (let i = 0; i < normalizedPacks.length; i += 1) {
      const pack = normalizedPacks[i];
      const mediaChecks = [
        { path: `catalog[${i}].posterUrl`, url: pack.posterUrl },
        { path: `catalog[${i}].videoUrl`, url: pack.videoUrl },
        ...pack.products.map((product, pIdx) => ({
          path: `catalog[${i}].products[${pIdx}].imageUrl`,
          url: product.imageUrl,
        })),
      ];

      for (const check of mediaChecks) {
        if (!check.url || !isSafeUrl(check.url)) {
          errors.push({
            code: 'UNSAFE_URL',
            path: check.path,
            message: `Invalid or unsafe media URL on ${check.path}.`,
          });
          continue;
        }
        if (checkMediaFiles && check.url.startsWith('/demo-media/')) {
          const relName = check.url.slice('/demo-media/'.length);
          const candidatePath = path.resolve(mediaDir, relName);
          const insideMediaDir =
            candidatePath === mediaDir || candidatePath.startsWith(mediaDir + path.sep);
          if (!insideMediaDir || !fs.existsSync(candidatePath)) {
            errors.push({
              code: 'MISSING_DEMO_MEDIA',
              path: check.path,
              message: `Demo media asset "${relName}" does not exist in demo-media directory.`,
            });
          }
        }
      }
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    summary: validation.summary,
    packs: normalizedPacks,
  };
}

async function seedPostgresCatalog(connectionString, packs) {
  const client = new pg.Client({ connectionString, connectionTimeoutMillis: 4000 });
  await client.connect();
  const inserted = { packs: 0, products: 0, categories: 0, collections: 0 };
  const skipped = { packs: 0, products: 0, categories: 0, collections: 0 };

  try {
    await client.query('BEGIN');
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
      const packRes = await client.query(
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
        const prodRes = await client.query(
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
        const catRes = await client.query(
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
        const colRes = await client.query(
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
    return { inserted, skipped };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

export async function runSeedDemoCatalogCli(argv = process.argv.slice(2)) {
  const { flags, unknown } = parseSeedArgs(argv);

  if (flags.help) {
    console.log(USAGE.trimEnd());
    return 0;
  }

  if (unknown.length > 0) {
    console.error(`Unknown option(s): ${unknown.join(', ')}\n${USAGE.trimEnd()}`);
    return 1;
  }

  const verification = verifyDemoCatalogAssets(Object.values(DEMO_PACKS));

  if (!verification.valid) {
    const report = {
      ok: false,
      mode: flags.verify ? 'verify' : flags.dryRun ? 'dry-run' : 'seed',
      mutated: false,
      summary: verification.summary,
      errors: verification.errors,
    };
    if (flags.json) {
      console.log(JSON.stringify(report, null, 2));
    } else {
      for (const err of verification.errors) {
        console.error(`error [${err.code}] ${err.path}: ${err.message}`);
      }
    }
    return 1;
  }

  if (flags.verify || flags.dryRun) {
    const mode = flags.verify && flags.dryRun
      ? 'verify+dry-run'
      : flags.verify
        ? 'verify'
        : 'dry-run';

    const report = {
      ok: true,
      mode,
      mutated: false,
      summary: verification.summary,
      ...(flags.dryRun
        ? {
            plan: {
              strategy: 'ON CONFLICT DO NOTHING (idempotent)',
              databaseConfigured: Boolean(process.env.DEMO_DATABASE_URL || process.env.DATABASE_URL),
              packs: verification.packs.map((pack) => ({
                id: pack.id,
                slug: pack.slug,
                productCount: pack.products.length,
                categories: pack.categories,
                collections: pack.collections,
              })),
            },
          }
        : {}),
    };

    if (flags.json) {
      console.log(JSON.stringify(report, null, 2));
    } else if (flags.dryRun) {
      console.log(
        `DRY-RUN OK: ${verification.summary.packCount} packs, ${verification.summary.productCount} products, ` +
          `${verification.summary.categoryCount} categories, ${verification.summary.collectionCount} collections ` +
          `verified (no database or disk mutations performed).`,
      );
    } else {
      console.log(
        `VERIFY OK: ${verification.summary.packCount} packs, ${verification.summary.productCount} products, ` +
          `${verification.summary.categoryCount} categories, ${verification.summary.collectionCount} collections, ` +
          `${verification.summary.mediaUrlsChecked} media URLs validated.`,
      );
    }
    return 0;
  }

  const connectionString = process.env.DEMO_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('Set DEMO_DATABASE_URL to the PostgreSQL demo catalog database (or pass --verify / --dry-run).');
  }

  const result = await seedPostgresCatalog(connectionString, verification.packs);
  if (flags.json) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          mode: 'seed',
          mutated: result.inserted.packs > 0 || result.inserted.products > 0 || result.inserted.categories > 0 || result.inserted.collections > 0,
          summary: verification.summary,
          inserted: result.inserted,
          skipped: result.skipped,
        },
        null,
        2,
      ),
    );
  } else {
    console.log(
      `Seeded the PostgreSQL demo catalog (inserted: ${result.inserted.packs} packs, ${result.inserted.products} products, ` +
        `${result.inserted.categories} categories, ${result.inserted.collections} collections; ` +
        `skipped existing: ${result.skipped.packs} packs, ${result.skipped.products} products).`,
    );
  }
  return 0;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  try {
    const code = await runSeedDemoCatalogCli(process.argv.slice(2));
    process.exitCode = code;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
