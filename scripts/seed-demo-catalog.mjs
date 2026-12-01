import pg from 'pg';
import { DEMO_PACKS } from '@templateforge/core';

const connectionString = process.env.DEMO_DATABASE_URL || process.env.DATABASE_URL;
if (!connectionString) throw new Error('Set DEMO_DATABASE_URL to the PostgreSQL demo catalog database.');

const client = new pg.Client({ connectionString, connectionTimeoutMillis: 4000 });
await client.connect();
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
  for (const pack of Object.values(DEMO_PACKS)) {
    await client.query(`
      INSERT INTO templateforge_demo.packs (id, content, poster_key, video_key)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (id) DO NOTHING
    `, [pack.id, JSON.stringify(pack), 'demo-media/' + pack.id + '.jpg', 'demo-media/' + pack.id + '.mp4']);
  }
  await client.query('COMMIT');
  console.log('Seeded the PostgreSQL demo catalog.');
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  await client.end();
}
