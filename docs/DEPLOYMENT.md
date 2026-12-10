# TeamVault Deployment & Cloud Provisioning Runbook (Stage 11)

## 1. Supabase Setup (Auth + PostgreSQL + RLS)
1. Create a Supabase project (Free Tier works for initial setup).
2. In **Authentication → Providers → Email**, disable **Confirm email** only if you prefer instant admin-created passwords, and ensure **Allow new users to sign up** (`enable_signup`) is **OFF**.
3. Run the two SQL migrations in the Supabase SQL Editor (or via `supabase db push`):
   - `supabase/migrations/0001_initial_schema.sql`
   - `supabase/migrations/0002_rls_policies.sql`
4. Copy `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY`.

## 2. Google Cloud Storage & Cloud Run Setup (Requires Billing Approval)
1. Review `docs/GCP_SETUP.md` (confirm region choice: `us-central1` for ≤5 GB free-tier testing vs `asia-south1` for India production latency with paid billing).
2. Provision the **private** GCS bucket with Uniform Bucket-Level Access & Public Access Prevention, and apply `infra/gcs-cors.json`.
3. Create the dedicated Cloud Run service account with `roles/storage.objectAdmin` (bucket-scoped) and `roles/iam.serviceAccountTokenCreator` (self-scoped for V4 Signed URLs).
4. Build & deploy `apps/api/Dockerfile` to Google Cloud Run (`--allow-unauthenticated` at ingress because API endpoints enforce Supabase JWT verification internally).

## 3. Bootstrap the First Admin Account (Once)
Run locally or via a one-time Cloud Run Job with `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_NAME`, and `BOOTSTRAP_ADMIN_PASSWORD`:
```bash
npm --workspace=apps/api run bootstrap:admin
```
This creates the single initial Admin and locks out further bootstrapping automatically.

## 4. Vercel Frontend Deployment
1. Connect GitHub repository to Vercel with Root Directory `apps/web` (or monorepo install `npm install` + build `npm --workspace=apps/web run build`, output `apps/web/dist`).
2. Set environment variables in Vercel:
   - `VITE_API_BASE_URL` = your Cloud Run HTTPS URL
   - `VITE_SUPABASE_URL` = your Supabase URL
   - `VITE_SUPABASE_ANON_KEY` = your Supabase Anon Key
3. Update `FRONTEND_ORIGIN` on Cloud Run and `infra/gcs-cors.json` on the GCS bucket to match your production Vercel HTTPS domain.

## 5. Live Cloud Verification
Once live credentials are configured, run:
```bash
node scripts/verify-live-e2e.mjs
```
