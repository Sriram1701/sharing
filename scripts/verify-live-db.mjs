import assert from 'node:assert/strict';
import pg from 'pg';

const { Client } = pg;

const projectRef = process.env.SUPABASE_PROJECT_REF;
const dbPassword = process.env.SUPABASE_DB_PASSWORD;

if (!projectRef || !dbPassword) {
  console.error('SUPABASE_PROJECT_REF and SUPABASE_DB_PASSWORD are required.');
  process.exit(1);
}

const connectionString = `postgresql://postgres:${encodeURIComponent(dbPassword)}@db.${projectRef}.supabase.co:5432/postgres`;

async function main() {
  const client = new Client({ connectionString, ssl: { rejectUnauthorized: false } });
  await client.connect();

  // 1. Check storage_settings singleton row & get_storage_usage_summary RPC
  const summaryRes = await client.query('SELECT * FROM public.get_storage_usage_summary();');
  assert.equal(summaryRes.rows.length, 1, 'Expected 1 storage_settings summary row');
  const summary = summaryRes.rows[0];
  assert.equal(Number(summary.warning_threshold), 70);
  assert.ok(summary.allowed_extensions.includes('mp4'));
  assert.ok(summary.allowed_extensions.includes('pdf'));

  // 2. Check RLS policies count across all 6 tables
  const policiesRes = await client.query(`
    SELECT tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN (
        'profiles', 'files', 'upload_sessions', 'activity_logs', 'storage_settings', 'invitations',
        'patients', 'patient_visits', 'patient_media'
      )
    ORDER BY tablename, policyname;
  `);
  assert.ok(policiesRes.rows.length >= 25, `Expected >= 25 RLS policies, got ${policiesRes.rows.length}`);

  // 3. Verify unauthenticated/non-admin role cannot query files, settings, or patient records without profile
  await client.query('BEGIN');
  try {
    await client.query("SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims', '{\"sub\":\"00000000-0000-0000-0000-000000000000\",\"role\":\"authenticated\"}', true);");
    const filesForUnknown = await client.query('SELECT count(*)::int AS c FROM public.files;');
    assert.equal(filesForUnknown.rows[0].c, 0, 'Unprovisioned user must see 0 files under RLS');
    const settingsForUnknown = await client.query('SELECT count(*)::int AS c FROM public.storage_settings;');
    assert.equal(settingsForUnknown.rows[0].c, 0, 'Unprovisioned user must see 0 storage_settings under RLS');
    const patientsForUnknown = await client.query('SELECT count(*)::int AS c FROM public.patients;');
    assert.equal(patientsForUnknown.rows[0].c, 0, 'Unauthorized user must see 0 patients under RLS');
  } finally {
    await client.query('ROLLBACK');
  }

  console.log(`Live Supabase DB verified: ${policiesRes.rows.length} RLS policies active and tested.`);
  await client.end();
}

main().catch((err) => {
  console.error('Live DB verification failed:', err);
  process.exit(1);
});
