// The only file that connects to PostgreSQL. Server only: it reads DATABASE_URL, which must never
// get a NEXT_PUBLIC_ prefix.
import { Pool } from 'pg';
import type { Db } from './handlers';

let pool: Pool | undefined;

export function getDb(): Db {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL belum diisi.');
  pool ??= new Pool({
    connectionString: url,
    max: 5,
    // Railway's internal address needs no TLS; its public address does (set DATABASE_SSL=true).
    ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
  });
  const p = pool;
  return {
    async tx(userId, fn) {
      const client = await p.connect();
      try {
        await client.query('begin');
        if (userId) await client.query(`select set_config('app.user_id', $1, true)`, [userId]);
        const out = await fn(async (sql, params) => (await client.query(sql, params as any[] | undefined)).rows);
        await client.query('commit');
        return out;
      } catch (e) {
        await client.query('rollback').catch(() => undefined);
        throw e;
      } finally {
        client.release();
      }
    },
  };
}
