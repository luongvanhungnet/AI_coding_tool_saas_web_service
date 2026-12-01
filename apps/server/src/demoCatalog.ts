import { Pool } from 'pg';
import { DEMO_PACKS, DemoPackSchema, type DemoPack } from '@templateforge/core';

export function createDemoCatalog(connectionString?: string) {
  const pool = connectionString ? new Pool({ connectionString, connectionTimeoutMillis: 4000 }) : undefined;
  return {
    async list(): Promise<DemoPack[]> {
      if (!pool) return Object.values(DEMO_PACKS);
      const { rows } = await pool.query('SELECT id, content, poster_key, video_key FROM templateforge_demo.packs ORDER BY id');
      return rows.map(row => {
        const pack = DemoPackSchema.parse(row.content);
        if (row.id !== pack.id || row.poster_key !== 'demo-media/' + pack.id + '.jpg'
          || row.video_key !== 'demo-media/' + pack.id + '.mp4') {
          throw new Error('Invalid demo storage keys for ' + pack.id);
        }
        return pack;
      });
    },
    async close(): Promise<void> {
      await pool?.end();
    },
  };
}
