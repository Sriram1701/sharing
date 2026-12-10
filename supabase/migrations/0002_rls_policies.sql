-- TeamVault Stage 3 Migration 0002: Row Level Security (RLS) Policies & Role Hardening

-- Helper functions for RLS evaluation
CREATE OR REPLACE FUNCTION public.current_profile_id()
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT id FROM public.profiles WHERE auth_user_id = auth.uid() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_active_member()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE auth_user_id = auth.uid()
      AND status = 'ACTIVE'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE auth_user_id = auth.uid()
      AND role = 'ADMIN'
      AND status = 'ACTIVE'
  );
$$;

-- Enable RLS on every table
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.files ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.upload_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.storage_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invitations ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners where applicable (service_role bypasses RLS by design in Supabase)
ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE public.files FORCE ROW LEVEL SECURITY;
ALTER TABLE public.upload_sessions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs FORCE ROW LEVEL SECURITY;
ALTER TABLE public.storage_settings FORCE ROW LEVEL SECURITY;
ALTER TABLE public.invitations FORCE ROW LEVEL SECURITY;

-- Prevent ordinary users from changing role/status via direct SQL updates
CREATE OR REPLACE FUNCTION public.prevent_role_or_status_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.is_admin() THEN
    IF NEW.role IS DISTINCT FROM OLD.role OR NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'Forbidden: role and status can only be modified by an administrator';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_prevent_escalation ON public.profiles;
CREATE TRIGGER trg_profiles_prevent_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.prevent_role_or_status_escalation();

-- Prevent ordinary users from changing file ownership or object_key
CREATE OR REPLACE FUNCTION public.prevent_file_ownership_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.is_admin() THEN
    IF NEW.uploaded_by IS DISTINCT FROM OLD.uploaded_by OR NEW.object_key IS DISTINCT FROM OLD.object_key THEN
      RAISE EXCEPTION 'Forbidden: file ownership and storage key cannot be changed';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_files_prevent_ownership_change ON public.files;
CREATE TRIGGER trg_files_prevent_ownership_change
  BEFORE UPDATE ON public.files
  FOR EACH ROW EXECUTE FUNCTION public.prevent_file_ownership_change();

-- PROFILES POLICIES
DROP POLICY IF EXISTS profiles_select_policy ON public.profiles;
CREATE POLICY profiles_select_policy ON public.profiles
  FOR SELECT
  USING (
    public.is_admin()
    OR (public.is_active_member() AND (status = 'ACTIVE' OR auth_user_id = auth.uid()))
  );

DROP POLICY IF EXISTS profiles_insert_admin_only ON public.profiles;
CREATE POLICY profiles_insert_admin_only ON public.profiles
  FOR INSERT
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS profiles_update_admin_only ON public.profiles;
CREATE POLICY profiles_update_admin_only ON public.profiles
  FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS profiles_delete_admin_only ON public.profiles;
CREATE POLICY profiles_delete_admin_only ON public.profiles
  FOR DELETE
  USING (public.is_admin());

-- FILES POLICIES (All active members can read shared files; only uploader or Admin can delete)
DROP POLICY IF EXISTS files_select_active_members ON public.files;
CREATE POLICY files_select_active_members ON public.files
  FOR SELECT
  USING (public.is_active_member() AND deleted_at IS NULL);

DROP POLICY IF EXISTS files_insert_active_members ON public.files;
CREATE POLICY files_insert_active_members ON public.files
  FOR INSERT
  WITH CHECK (
    public.is_active_member()
    AND uploaded_by = public.current_profile_id()
  );

DROP POLICY IF EXISTS files_update_owner_or_admin ON public.files;
CREATE POLICY files_update_owner_or_admin ON public.files
  FOR UPDATE
  USING (
    public.is_admin()
    OR (public.is_active_member() AND uploaded_by = public.current_profile_id())
  )
  WITH CHECK (
    public.is_admin()
    OR (public.is_active_member() AND uploaded_by = public.current_profile_id())
  );

DROP POLICY IF EXISTS files_delete_owner_or_admin ON public.files;
CREATE POLICY files_delete_owner_or_admin ON public.files
  FOR DELETE
  USING (
    public.is_admin()
    OR (public.is_active_member() AND uploaded_by = public.current_profile_id())
  );

-- UPLOAD_SESSIONS POLICIES
DROP POLICY IF EXISTS upload_sessions_select_policy ON public.upload_sessions;
CREATE POLICY upload_sessions_select_policy ON public.upload_sessions
  FOR SELECT
  USING (
    public.is_admin()
    OR (public.is_active_member() AND member_id = public.current_profile_id())
  );

DROP POLICY IF EXISTS upload_sessions_insert_policy ON public.upload_sessions;
CREATE POLICY upload_sessions_insert_policy ON public.upload_sessions
  FOR INSERT
  WITH CHECK (
    public.is_active_member()
    AND member_id = public.current_profile_id()
  );

DROP POLICY IF EXISTS upload_sessions_update_policy ON public.upload_sessions;
CREATE POLICY upload_sessions_update_policy ON public.upload_sessions
  FOR UPDATE
  USING (
    public.is_admin()
    OR (public.is_active_member() AND member_id = public.current_profile_id())
  )
  WITH CHECK (
    public.is_admin()
    OR (public.is_active_member() AND member_id = public.current_profile_id())
  );

DROP POLICY IF EXISTS upload_sessions_delete_admin_only ON public.upload_sessions;
CREATE POLICY upload_sessions_delete_admin_only ON public.upload_sessions
  FOR DELETE
  USING (public.is_admin());

-- ACTIVITY_LOGS POLICIES (Immutable to ordinary members; read own or Admin reads all)
DROP POLICY IF EXISTS activity_logs_select_policy ON public.activity_logs;
CREATE POLICY activity_logs_select_policy ON public.activity_logs
  FOR SELECT
  USING (
    public.is_admin()
    OR (public.is_active_member() AND member_id = public.current_profile_id())
  );

DROP POLICY IF EXISTS activity_logs_insert_admin_only ON public.activity_logs;
CREATE POLICY activity_logs_insert_admin_only ON public.activity_logs
  FOR INSERT
  WITH CHECK (public.is_admin());

-- STORAGE_SETTINGS POLICIES
DROP POLICY IF EXISTS storage_settings_select_active ON public.storage_settings;
CREATE POLICY storage_settings_select_active ON public.storage_settings
  FOR SELECT
  USING (public.is_active_member());

DROP POLICY IF EXISTS storage_settings_update_admin_only ON public.storage_settings;
CREATE POLICY storage_settings_update_admin_only ON public.storage_settings
  FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- INVITATIONS POLICIES (Admin only)
DROP POLICY IF EXISTS invitations_admin_all ON public.invitations;
CREATE POLICY invitations_admin_all ON public.invitations
  FOR ALL
  USING (public.is_admin())
  WITH CHECK (public.is_admin());
