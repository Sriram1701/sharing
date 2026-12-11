import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

const { Client } = pg;

const dbUrl = process.env.SUPABASE_DB_URL;
const projectRef = process.env.SUPABASE_PROJECT_REF;
const dbPassword = process.env.SUPABASE_DB_PASSWORD;

if (!dbUrl && (!projectRef || !dbPassword)) {
  console.error('Set SUPABASE_DB_URL or both SUPABASE_PROJECT_REF and SUPABASE_DB_PASSWORD.');
  process.exit(1);
}

const connectionString =
  dbUrl ||
  `postgresql://postgres:${encodeURIComponent(dbPassword)}@db.${projectRef}.supabase.co:5432/postgres`;

async function main() {
  const client = new Client({
    connectionString,
    ssl: { rejectUnauthorized: false },
  });

  await client.connect();
  console.log('Connected to Supabase PostgreSQL.');

  const migrationsDir = path.resolve(process.cwd(), 'supabase/migrations');
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  for (const file of files) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    console.log(`Applying ${file}...`);
    await client.query(sql);
    console.log(`Applied ${file} successfully.`);
  }

  const res = await client.query(`
    SELECT tablename, rowsecurity
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename IN (
        'profiles', 'files', 'upload_sessions', 'activity_logs', 'storage_settings', 'invitations',
        'patients', 'patient_visits', 'patient_media'
      )
    ORDER BY tablename;
  `);

  console.table(res.rows);
  await client.end();
}

main().catch((err) => {
  console.error('Migration failed:', err.message);
  process.exit(1);
});
