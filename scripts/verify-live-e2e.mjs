/**
 * TeamVault Live Cloud End-to-End Verification Script (Section 18)
 *
 * Requires a live running TeamVault API + Supabase Auth/DB + Private GCS Bucket:
 *   API_BASE_URL=http://localhost:8080
 *   SUPABASE_URL=https://...
 *   SUPABASE_ANON_KEY=...
 *   ADMIN_EMAIL=...
 *   ADMIN_PASSWORD=...
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const API_BASE = (process.env.API_BASE_URL || 'http://localhost:8080').replace(/\/+$/, '');
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
const ADMIN_EMAIL = process.env.ADMIN_EMAIL;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;

if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !ADMIN_EMAIL || !ADMIN_PASSWORD) {
  console.error(
    'Live E2E skipped: set SUPABASE_URL, SUPABASE_ANON_KEY, ADMIN_EMAIL, ADMIN_PASSWORD to run against real cloud resources.',
  );
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

async function signIn(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.session) throw new Error(`Login failed for ${email}: ${error?.message}`);
  return data.session.access_token;
}

async function api(path, token, init = {}) {
  const headers = {
    Authorization: `Bearer ${token}`,
    ...(init.headers || {}),
  };
  if (init.body !== undefined && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

async function main() {
  const health = await fetch(`${API_BASE}/health`).then((r) => r.json());
  assert.equal(health.dependencies.database, 'healthy', 'Supabase PostgreSQL must be healthy');
  assert.equal(health.dependencies.storage, 'healthy', 'GCS private bucket must be healthy');

  const adminToken = await signIn(ADMIN_EMAIL, ADMIN_PASSWORD);
  const runSuffix = crypto.randomBytes(3).toString('hex');
  const m1Email = `e2e-m1-${runSuffix}@example.com`;
  const m2Email = `e2e-m2-${runSuffix}@example.com`;
  const tempPassword = `TvTest!${runSuffix}99`;

  // 1. Admin creates Member 1 & Member 2
  const m1Create = await api('/api/admin/members', adminToken, {
    method: 'POST',
    body: JSON.stringify({ fullName: 'E2E Member 1', email: m1Email, password: tempPassword }),
  });
  assert.equal(m1Create.status, 201);

  const m2Create = await api('/api/admin/members', adminToken, {
    method: 'POST',
    body: JSON.stringify({ fullName: 'E2E Member 2', email: m2Email, password: tempPassword }),
  });
  assert.equal(m2Create.status, 201);

  // 2. Member 1 logs in and uploads real bytes to GCS signed resumable URL
  const m1Token = await signIn(m1Email, tempPassword);
  const payloadBytes = Buffer.from('TeamVault real GCS object verification payload');

  const init = await api('/api/uploads/initiate', m1Token, {
    method: 'POST',
    body: JSON.stringify({
      fileName: `e2e-${runSuffix}.txt`,
      mimeType: 'text/plain',
      fileSizeBytes: payloadBytes.byteLength,
      idempotencyKey: crypto.randomUUID(),
    }),
  });
  assert.equal(init.status, 201);

  let putRes;
  if (init.body.uploadStrategy === 'supabase-signed-put') {
    const form = new FormData();
    form.append('cacheControl', '3600');
    form.append('', new Blob([payloadBytes], { type: 'text/plain' }), `e2e-${runSuffix}.txt`);
    putRes = await fetch(init.body.resumableUploadUrl, {
      method: 'PUT',
      headers: { 'x-upsert': 'true' },
      body: form,
    });
  } else {
    putRes = await fetch(init.body.resumableUploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': 'text/plain',
        'Content-Range': `bytes 0-${payloadBytes.byteLength - 1}/${payloadBytes.byteLength}`,
      },
      body: payloadBytes,
    });
  }
  assert.ok(putRes.ok, `Direct cloud upload failed with status ${putRes.status}`);

  const complete = await api(`/api/uploads/${init.body.uploadSessionId}/complete`, m1Token, {
    method: 'POST',
    body: JSON.stringify({ mimeType: 'text/plain' }),
  });
  assert.equal(complete.status, 201);
  const fileId = complete.body.file.id;

  // 3. Member 2 views & downloads actual GCS object
  const m2Token = await signIn(m2Email, tempPassword);
  const dl = await api(`/api/files/${fileId}/download-url`, m2Token, {
    method: 'POST',
    body: JSON.stringify({ disposition: 'attachment' }),
  });
  assert.equal(dl.status, 200);
  const downloadedText = await fetch(dl.body.url).then((r) => r.text());
  assert.equal(downloadedText, payloadBytes.toString('utf8'));

  // 4. Member 2 cannot delete Member 1's file
  const m2Del = await api(`/api/files/${fileId}`, m2Token, { method: 'DELETE' });
  assert.equal(m2Del.status, 403);

  // 5. Admin deletes file & deactivates Member 1
  const adminDel = await api(`/api/files/${fileId}`, adminToken, { method: 'DELETE' });
  assert.equal(adminDel.status, 200);

  const deact = await api(`/api/admin/members/${m1Create.body.member.id}/status`, adminToken, {
    method: 'PATCH',
    body: JSON.stringify({ status: 'INACTIVE' }),
  });
  assert.equal(deact.status, 200);

  const denied = await api('/api/files', m1Token);
  assert.equal(denied.status, 403);

  console.log('All live Supabase + Google Cloud Storage E2E checks passed!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
