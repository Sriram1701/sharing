import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const migrationsDir = path.resolve(process.cwd(), 'supabase/migrations');
const schemaSql = fs.readFileSync(path.join(migrationsDir, '0001_initial_schema.sql'), 'utf8');
const rlsSql = fs.readFileSync(path.join(migrationsDir, '0002_rls_policies.sql'), 'utf8');
const patientSql = fs.readFileSync(path.join(migrationsDir, '0003_patient_records.sql'), 'utf8');

const requiredTables = [
  'profiles',
  'files',
  'upload_sessions',
  'activity_logs',
  'storage_settings',
  'invitations',
];

for (const table of requiredTables) {
  assert.match(
    schemaSql,
    new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table}\\b`),
    `Missing table definition: ${table}`,
  );
  assert.match(
    rlsSql,
    new RegExp(`ALTER TABLE public\\.${table} ENABLE ROW LEVEL SECURITY`),
    `Missing RLS enablement: ${table}`,
  );
  assert.match(
    rlsSql,
    new RegExp(`ALTER TABLE public\\.${table} FORCE ROW LEVEL SECURITY`),
    `Missing FORCE RLS: ${table}`,
  );
}

assert.match(schemaSql, /reserve_upload_session/, 'Missing atomic quota reservation RPC');
assert.match(schemaSql, /get_storage_usage_summary/, 'Missing storage usage summary RPC');
assert.match(rlsSql, /prevent_role_or_status_escalation/, 'Missing role escalation guard');
assert.match(rlsSql, /prevent_file_ownership_change/, 'Missing file ownership guard');

for (const table of ['patients', 'patient_visits', 'patient_media']) {
  assert.match(
    patientSql,
    new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table}\\b`),
    `Missing patient table: ${table}`,
  );
  assert.match(
    patientSql,
    new RegExp(`ALTER TABLE public\\.${table} FORCE ROW LEVEL SECURITY`),
    `Missing FORCE RLS on ${table}`,
  );
}

// Also verify PWA manifest & service worker from Stage 2 output
const manifestPath = path.resolve(process.cwd(), 'apps/web/dist/manifest.webmanifest');
const swPath = path.resolve(process.cwd(), 'apps/web/dist/sw.js');
assert.ok(fs.existsSync(manifestPath), 'Missing built PWA manifest');
assert.ok(fs.existsSync(swPath), 'Missing built service worker');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
assert.equal(manifest.display, 'standalone');
const swCode = fs.readFileSync(swPath, 'utf8');
assert.match(swCode, /NetworkOnly/, 'Service worker must keep NetworkOnly for API/cloud URLs');

console.log('Stage 2 PWA build & Stage 3 SQL/RLS static verification passed.');
