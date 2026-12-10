-- TeamVault Stage 3 Migration 0001: Initial Schema, Indexes, Constraints & Quota Functions

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Shared updated_at trigger function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- 1. TABLE: profiles
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_user_id UUID UNIQUE NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL CHECK (char_length(trim(full_name)) >= 1),
  email TEXT UNIQUE NOT NULL CHECK (email = lower(trim(email))),
  role TEXT NOT NULL DEFAULT 'MEMBER' CHECK (role IN ('ADMIN', 'MEMBER')),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE', 'INVITED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_auth_user_id ON public.profiles (auth_user_id);
CREATE INDEX IF NOT EXISTS idx_profiles_status_role ON public.profiles (status, role);

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2. TABLE: files
CREATE TABLE IF NOT EXISTS public.files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  original_file_name TEXT NOT NULL CHECK (char_length(trim(original_file_name)) >= 1),
  object_key TEXT UNIQUE NOT NULL,
  mime_type TEXT NOT NULL,
  file_extension TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0),
  uploaded_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  upload_status TEXT NOT NULL DEFAULT 'COMPLETED' CHECK (upload_status IN ('COMPLETED', 'FAILED', 'DELETED')),
  checksum TEXT,
  description TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_files_active_created_at
  ON public.files (created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_files_uploaded_by_active
  ON public.files (uploaded_by, created_at DESC)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_files_extension_active
  ON public.files (file_extension)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_files_size_active
  ON public.files (file_size_bytes)
  WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_files_name_trgm
  ON public.files USING gin (original_file_name gin_trgm_ops)
  WHERE deleted_at IS NULL;

DROP TRIGGER IF EXISTS trg_files_updated_at ON public.files;
CREATE TRIGGER trg_files_updated_at
  BEFORE UPDATE ON public.files
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 3. TABLE: upload_sessions
CREATE TABLE IF NOT EXISTS public.upload_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  object_key TEXT UNIQUE NOT NULL,
  upload_status TEXT NOT NULL DEFAULT 'INITIATED'
    CHECK (upload_status IN ('INITIATED', 'UPLOADING', 'COMPLETED', 'FAILED', 'CANCELLED')),
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0),
  idempotency_key TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (member_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_upload_sessions_member_status
  ON public.upload_sessions (member_id, upload_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_upload_sessions_expires_at
  ON public.upload_sessions (expires_at)
  WHERE upload_status IN ('INITIATED', 'UPLOADING');

DROP TRIGGER IF EXISTS trg_upload_sessions_updated_at ON public.upload_sessions;
CREATE TRIGGER trg_upload_sessions_updated_at
  BEFORE UPDATE ON public.upload_sessions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 4. TABLE: activity_logs
CREATE TABLE IF NOT EXISTS public.activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  file_id UUID REFERENCES public.files(id) ON DELETE SET NULL,
  action_type TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_activity_logs_created_at
  ON public.activity_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_activity_logs_member
  ON public.activity_logs (member_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_activity_logs_action
  ON public.activity_logs (action_type, created_at DESC);

-- 5. TABLE: storage_settings (Singleton config row)
CREATE TABLE IF NOT EXISTS public.storage_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  singleton_key BOOLEAN NOT NULL DEFAULT TRUE UNIQUE CHECK (singleton_key = TRUE),
  max_storage_bytes BIGINT NOT NULL DEFAULT 1099511627776 CHECK (max_storage_bytes > 0), -- 1 TiB default
  warning_threshold INTEGER NOT NULL DEFAULT 70 CHECK (warning_threshold BETWEEN 1 AND 100),
  max_file_size_bytes BIGINT NOT NULL DEFAULT 5368709120 CHECK (max_file_size_bytes > 0), -- 5 GiB
  max_daily_upload_bytes BIGINT NOT NULL DEFAULT 53687091200 CHECK (max_daily_upload_bytes > 0), -- 50 GiB
  max_concurrent_uploads INTEGER NOT NULL DEFAULT 3 CHECK (max_concurrent_uploads BETWEEN 1 AND 20),
  allowed_extensions TEXT[] NOT NULL DEFAULT ARRAY[
    'jpg','jpeg','png','webp','gif',
    'mp4','mov','avi','mkv',
    'pdf','doc','docx','xls','xlsx','ppt','pptx','txt','csv',
    'zip','rar'
  ],
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_storage_settings_updated_at ON public.storage_settings;
CREATE TRIGGER trg_storage_settings_updated_at
  BEFORE UPDATE ON public.storage_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

INSERT INTO public.storage_settings (singleton_key)
VALUES (TRUE)
ON CONFLICT (singleton_key) DO NOTHING;

-- 6. TABLE: invitations
CREATE TABLE IF NOT EXISTS public.invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL CHECK (email = lower(trim(email))),
  full_name TEXT,
  role TEXT NOT NULL DEFAULT 'MEMBER' CHECK (role IN ('ADMIN', 'MEMBER')),
  invitation_status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (invitation_status IN ('PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED')),
  invited_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_invitations_email_status
  ON public.invitations (email, invitation_status, created_at DESC);

-- Storage usage summary RPC (reads active committed bytes + pending reservations)
CREATE OR REPLACE FUNCTION public.get_storage_usage_summary()
RETURNS TABLE (
  used_bytes BIGINT,
  pending_bytes BIGINT,
  max_storage_bytes BIGINT,
  warning_threshold INTEGER,
  max_file_size_bytes BIGINT,
  max_daily_upload_bytes BIGINT,
  max_concurrent_uploads INTEGER,
  allowed_extensions TEXT[]
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    COALESCE((SELECT SUM(f.file_size_bytes)::BIGINT FROM public.files f WHERE f.deleted_at IS NULL AND f.upload_status = 'COMPLETED'), 0) AS used_bytes,
    COALESCE((SELECT SUM(s.file_size_bytes)::BIGINT FROM public.upload_sessions s WHERE s.upload_status IN ('INITIATED', 'UPLOADING') AND s.expires_at > now()), 0) AS pending_bytes,
    cfg.max_storage_bytes,
    cfg.warning_threshold,
    cfg.max_file_size_bytes,
    cfg.max_daily_upload_bytes,
    cfg.max_concurrent_uploads,
    cfg.allowed_extensions
  FROM public.storage_settings cfg
  WHERE cfg.singleton_key = TRUE
  LIMIT 1;
$$;

-- Transaction-safe upload reservation to prevent race conditions across concurrent members
CREATE OR REPLACE FUNCTION public.reserve_upload_session(
  p_session_id UUID,
  p_member_id UUID,
  p_file_name TEXT,
  p_object_key TEXT,
  p_file_size_bytes BIGINT,
  p_idempotency_key TEXT,
  p_expires_at TIMESTAMPTZ
)
RETURNS TABLE (
  allowed BOOLEAN,
  reason TEXT,
  session_id UUID
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing_id UUID;
  v_cfg RECORD;
  v_used BIGINT;
  v_pending BIGINT;
  v_daily_used BIGINT;
  v_active_count INTEGER;
BEGIN
  -- Serialize quota checks inside transaction
  PERFORM pg_advisory_xact_lock(9482716);

  IF p_idempotency_key IS NOT NULL THEN
    SELECT id INTO v_existing_id
    FROM public.upload_sessions
    WHERE member_id = p_member_id AND idempotency_key = p_idempotency_key
    LIMIT 1;

    IF v_existing_id IS NOT NULL THEN
      RETURN QUERY SELECT FALSE, 'DUPLICATE_REQUEST', v_existing_id;
      RETURN;
    END IF;
  END IF;

  SELECT * INTO v_cfg FROM public.storage_settings WHERE singleton_key = TRUE LIMIT 1;

  IF p_file_size_bytes > v_cfg.max_file_size_bytes THEN
    RETURN QUERY SELECT FALSE, 'FILE_TOO_LARGE', NULL::UUID;
    RETURN;
  END IF;

  SELECT COUNT(*) INTO v_active_count
  FROM public.upload_sessions
  WHERE member_id = p_member_id
    AND upload_status IN ('INITIATED', 'UPLOADING')
    AND expires_at > now();

  IF v_active_count >= v_cfg.max_concurrent_uploads THEN
    RETURN QUERY SELECT FALSE, 'CONCURRENT_LIMIT_REACHED', NULL::UUID;
    RETURN;
  END IF;

  SELECT COALESCE(SUM(file_size_bytes), 0)::BIGINT INTO v_daily_used
  FROM public.files
  WHERE uploaded_by = p_member_id
    AND deleted_at IS NULL
    AND created_at >= date_trunc('day', now());

  IF (v_daily_used + p_file_size_bytes) > v_cfg.max_daily_upload_bytes THEN
    RETURN QUERY SELECT FALSE, 'DAILY_QUOTA_REACHED', NULL::UUID;
    RETURN;
  END IF;

  SELECT COALESCE(SUM(file_size_bytes), 0)::BIGINT INTO v_used
  FROM public.files
  WHERE deleted_at IS NULL AND upload_status = 'COMPLETED';

  SELECT COALESCE(SUM(file_size_bytes), 0)::BIGINT INTO v_pending
  FROM public.upload_sessions
  WHERE upload_status IN ('INITIATED', 'UPLOADING') AND expires_at > now();

  IF (v_used + v_pending + p_file_size_bytes) > v_cfg.max_storage_bytes THEN
    RETURN QUERY SELECT FALSE, 'STORAGE_QUOTA_REACHED', NULL::UUID;
    RETURN;
  END IF;

  INSERT INTO public.upload_sessions (
    id, member_id, file_name, object_key, upload_status, file_size_bytes, idempotency_key, expires_at
  ) VALUES (
    p_session_id, p_member_id, p_file_name, p_object_key, 'INITIATED', p_file_size_bytes, p_idempotency_key, p_expires_at
  );

  RETURN QUERY SELECT TRUE, 'OK', p_session_id;
END;
$$;
