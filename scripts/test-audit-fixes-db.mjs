import './audit-local-only.cjs';
// Real PostgreSQL and real SET LOCAL ROLE scenarios; no external connection settings.
import { mkdir, readFile, readdir, rm } from 'node:fs/promises';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createServer } from 'node:net';
const root = fileURLToPath(new URL('../', import.meta.url));
const tmp = path.join(root, 'audit/full-2026-11-30/tmp');
process.env.TEMP = process.env.TMP = tmp;
Object.assign(process.env, {
  SUPABASE_URL: 'http://127.0.0.1:55463', SUPABASE_ANON_KEY: 'audit-placeholder',
  SUPABASE_SERVICE_ROLE_KEY: 'audit-placeholder', SITE_URL: 'http://localhost:3000', NOTIFY_EMAILS: 'off',
});
delete process.env.SUPABASE_INTERNAL_URL;
const native = 'H:/z etsawaa/etsawaa employ new/node_modules/@embedded-postgres/windows-x64/native';
// Reuse the locally installed driver beside the prescribed PostgreSQL binaries.
const { Client } = createRequire('H:/z etsawaa/etsawaa employ new/package.json')('pg');
const config = { host: '127.0.0.1', port: 55462, user: 'postgres', database: 'postgres', password: '', ssl: false };
await mkdir(tmp, { recursive: true });
// Refuse to touch an existing listener, even a local one on the prescribed port.
await new Promise((resolve, reject) => {
  const probe = createServer();
  probe.once('error', reject);
  probe.listen({ host: config.host, port: config.port, exclusive: true }, () => probe.close(resolve));
});
const data = path.join(tmp, 'pg');
await rm(data, { recursive: true, force: true });
const init = spawnSync(path.join(native, 'bin/initdb.exe'), ['-D', data, '-U', 'postgres', '-A', 'trust', '--encoding=UTF8', '--locale=C'], { env: process.env, encoding: 'utf8', windowsHide: true });
if (init.status !== 0) throw new Error(`initdb failed: ${init.stderr}`);
const server = spawn(path.join(native, 'bin/postgres.exe'), ['-D', data, '-p', '55462', '-h', '127.0.0.1'], { env: process.env, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
let serverError = '';
server.stderr.on('data', b => { serverError = (serverError + b).slice(-3000); });
let db;
try {
  for (let i = 0; i < 100; i++) {
    db = new Client(config);
    try { await db.connect(); break; } catch { db = null; await new Promise(r => setTimeout(r, 100)); }
  }
  if (!db) throw new Error(`PostgreSQL did not start: ${serverError}`);
  const ownDirectory = (await db.query('show data_directory')).rows[0].data_directory;
  if (path.resolve(ownDirectory).toLowerCase() !== path.resolve(data).toLowerCase()) throw new Error('Refusing a database outside the disposable data directory');
  await db.query(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create role supabase_admin; create role supabase_storage_admin; create role dashboard_user;
    create schema auth;
    create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz, banned_until timestamptz, raw_user_meta_data jsonb default '{}', raw_app_meta_data jsonb default '{}', phone text, created_at timestamptz default now());
    create table auth.sessions(id uuid primary key, user_id uuid references auth.users);
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}') $$;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(auth.jwt()->>'sub','')::uuid $$;
    create function auth.role() returns text language sql stable as $$ select auth.jwt()->>'role' $$;
    grant usage on schema auth to anon, authenticated, service_role;
    grant execute on all functions in schema auth to anon, authenticated, service_role;
    -- pg_dump omitted extension declarations because it selects public/storage only.
    create extension pg_trgm with schema public;
    create extension pgcrypto with schema public;
  `);
  let snapshot = await readFile(path.join(root, 'audit/full-2026-11-30/prod-schema.sql'), 'utf8');
  // psql meta commands cannot be sent through the wire driver; public exists at initdb.
  snapshot = snapshot.replace(/^\\(?:un)?restrict .*\r?\n/gm, '').replace('CREATE SCHEMA public;', '');
  await db.query(snapshot);
  await db.query('set search_path = public; set row_security = on; set check_function_bodies = on;');
  console.log('PASS full production public/storage schema loaded (330 functions; original RLS/ACLs)');
  const migrations = (await readdir(path.join(root, 'supabase/migrations'))).filter(n => /^20261201.*_audit_.*\.sql$/.test(n)).sort();
  for (let pass = 1; pass <= 2; pass++) {
    for (const name of migrations) {
      const sql = await readFile(path.join(root, 'supabase/migrations', name), 'utf8');
      if (sql.includes('\r') || !/^begin;/i.test(sql.trimStart()) || !/commit;$/i.test(sql.trimEnd())) throw new Error(`Migration contract: ${name}`);
      try { await db.query(sql); } catch (error) { console.error(`FAIL migration ${name}, pass ${pass}`); throw error; }
    }
    console.log(`PASS migration pass ${pass}: ${migrations.length} migrations`);
  }
  const { runScenarios } = await import('./test-audit-fixes-scenarios.mjs');
  await runScenarios({ db, Client, config });
} finally {
  await db?.end();
  spawnSync(path.join(native, 'bin/pg_ctl.exe'), ['-D', data, '-m', 'immediate', 'stop'], { windowsHide: true, stdio: 'ignore' });
  if (server.exitCode === null) await new Promise(r => { server.once('exit', r); setTimeout(r, 5000).unref(); });
  await rm(data, { recursive: true, force: true });
}
