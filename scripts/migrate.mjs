// Applies db/migrations/*.sql once each (in name order) and, on the very first run, creates the
// Master account from INITIAL_MASTER_* variables. Safe to run on every start.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('[migrate] DATABASE_URL belum diisi.');
  process.exit(1);
}

const dir = fileURLToPath(new URL('../db/migrations/', import.meta.url));
const client = new pg.Client({
  connectionString: url,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
});

try {
  await client.connect();
  await client.query('select pg_advisory_lock(727274)'); // two instances starting together must not race
  await client.query('create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())');
  const applied = new Set((await client.query('select name from schema_migrations')).rows.map((r) => r.name));

  for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    if (applied.has(file)) continue;
    console.log(`[migrate] menjalankan ${file}`);
    try {
      await client.query('begin');
      await client.query(readFileSync(dir + file, 'utf8'));
      await client.query('insert into schema_migrations(name) values ($1)', [file]);
      await client.query('commit');
    } catch (e) {
      await client.query('rollback').catch(() => undefined);
      throw e;
    }
  }

  const password = process.env.INITIAL_MASTER_PASSWORD;
  if (password) {
    const username = process.env.INITIAL_MASTER_USERNAME || 'master';
    const created = (await client.query('select app_bootstrap_master($1, $2, $3) as created', [username, 'Master', password])).rows[0]?.created;
    console.log(created
      ? `[migrate] akun Master "${username}" dibuat. Hapus INITIAL_MASTER_PASSWORD dari variabel sekarang.`
      : '[migrate] akun sudah ada; INITIAL_MASTER_PASSWORD diabaikan. Sebaiknya hapus variabel itu.');
  }
  console.log('[migrate] selesai.');
} catch (e) {
  console.error('[migrate] gagal:', e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}
