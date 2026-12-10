import crypto from 'node:crypto';
import { loadConfig } from '../config/env.js';
import {
  createSupabaseClientAdmin,
  SupabaseAuthAdapter,
  SupabaseDatabaseAdapter,
} from '../services/supabase.js';

async function main() {
  const config = loadConfig();
  const email = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim();
  const fullName = process.env.BOOTSTRAP_ADMIN_NAME?.trim() || 'TeamVault Admin';
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD?.trim();

  if (!email || !password || password.length < 10) {
    console.error(
      'Set BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD (min 10 chars) in environment.',
    );
    process.exit(1);
  }

  const client = createSupabaseClientAdmin(config);
  if (!client) {
    console.error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');
    process.exit(1);
  }

  const auth = new SupabaseAuthAdapter(client);
  const db = new SupabaseDatabaseAdapter(client);

  const adminCount = await db.countAdmins();
  if (adminCount > 0) {
    console.error('An administrator already exists. Bootstrap aborted.');
    process.exit(1);
  }

  const { authUserId } = await auth.createUser({
    email,
    password,
    fullName,
    emailConfirm: true,
  });

  const admin = await db.createProfile({
    authUserId,
    fullName,
    email,
    role: 'ADMIN',
    status: 'ACTIVE',
  });

  await db.recordActivity({
    memberId: admin.id,
    actionType: 'MEMBER_CREATED',
    metadata: { role: 'ADMIN', bootstrapCli: true, runId: crypto.randomUUID() },
  });

  console.log(`Initial Admin provisioned successfully: ${admin.email} (${admin.id})`);
}

main().catch((err) => {
  console.error('Bootstrap failed:', err);
  process.exit(1);
});
