-- TeamVault Migration 0004: Explicit Schema, Table, Sequence & Function Privileges
-- Ensures service_role and RLS-gated authenticated roles have required PostgreSQL privileges
-- regardless of whether migrations were applied via Supabase SQL Editor or direct pg client.

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT ALL ON ALL FUNCTIONS IN SCHEMA public TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.profiles,
  public.files,
  public.upload_sessions,
  public.storage_settings,
  public.invitations,
  public.patients,
  public.patient_visits,
  public.patient_media
TO authenticated;

-- Activity logs remain read-only (scoped by RLS) for authenticated users
GRANT SELECT ON public.activity_logs TO authenticated;

GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;
