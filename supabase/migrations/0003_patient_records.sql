-- TeamVault Medical Patient Photo & Video Management Migration (0003)
-- Non-destructive extension to existing TeamVault schema.

-- 1. Extend profiles.role to support DOCTOR alongside ADMIN and MEMBER
ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_role_check;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_role_check CHECK (role IN ('ADMIN', 'DOCTOR', 'MEMBER'));

-- 2. Tag files & upload_sessions with scope ('SHARED' vs 'PATIENT') so confidential medical media
--    reuses private object storage without leaking into general TeamVault shared library views.
ALTER TABLE public.files
  ADD COLUMN IF NOT EXISTS scope TEXT NOT NULL DEFAULT 'SHARED'
  CHECK (scope IN ('SHARED', 'PATIENT'));

ALTER TABLE public.upload_sessions
  ADD COLUMN IF NOT EXISTS scope TEXT NOT NULL DEFAULT 'SHARED'
  CHECK (scope IN ('SHARED', 'PATIENT'));

CREATE INDEX IF NOT EXISTS idx_files_scope_active
  ON public.files (scope, created_at DESC)
  WHERE deleted_at IS NULL;

-- 3. Clinical staff helper (ADMIN or DOCTOR with ACTIVE status)
CREATE OR REPLACE FUNCTION public.is_clinical_staff()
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
      AND role IN ('ADMIN', 'DOCTOR')
      AND status = 'ACTIVE'
  );
$$;

-- Tighten files SELECT policy so non-clinical MEMBERs only see 'SHARED' files
DROP POLICY IF EXISTS files_select_active_members ON public.files;
CREATE POLICY files_select_active_members ON public.files
  FOR SELECT
  USING (
    public.is_active_member()
    AND deleted_at IS NULL
    AND (scope = 'SHARED' OR public.is_clinical_staff())
  );

-- 4. TABLE: patients
CREATE TABLE IF NOT EXISTS public.patients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_name TEXT NOT NULL CHECK (char_length(trim(patient_name)) >= 1),
  patient_reference_id TEXT NOT NULL CHECK (char_length(trim(patient_reference_id)) >= 1),
  reference_info TEXT,
  consent_recorded BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_patients_reference_id_unique
  ON public.patients (lower(trim(patient_reference_id)));

CREATE INDEX IF NOT EXISTS idx_patients_name_trgm
  ON public.patients USING gin (patient_name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_patients_status_created
  ON public.patients (status, created_at DESC);

DROP TRIGGER IF EXISTS trg_patients_updated_at ON public.patients;
CREATE TRIGGER trg_patients_updated_at
  BEFORE UPDATE ON public.patients
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 5. TABLE: patient_visits
CREATE TABLE IF NOT EXISTS public.patient_visits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
  visit_number INTEGER NOT NULL CHECK (visit_number >= 1),
  disease_name TEXT NOT NULL CHECK (char_length(trim(disease_name)) >= 1),
  disease_stage TEXT NOT NULL DEFAULT 'Initial Consultation',
  visit_date TIMESTAMPTZ NOT NULL DEFAULT now(),
  doctor_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  medical_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (patient_id, visit_number)
);

CREATE INDEX IF NOT EXISTS idx_patient_visits_patient_date
  ON public.patient_visits (patient_id, visit_date DESC);

CREATE INDEX IF NOT EXISTS idx_patient_visits_disease
  ON public.patient_visits (lower(disease_name), lower(disease_stage));

DROP TRIGGER IF EXISTS trg_patient_visits_updated_at ON public.patient_visits;
CREATE TRIGGER trg_patient_visits_updated_at
  BEFORE UPDATE ON public.patient_visits
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Transaction-safe visit creation helper that guarantees monotonic Visit 01, 02, 03...
CREATE OR REPLACE FUNCTION public.create_patient_visit_atomic(
  p_patient_id UUID,
  p_disease_name TEXT,
  p_disease_stage TEXT,
  p_visit_date TIMESTAMPTZ,
  p_doctor_id UUID,
  p_medical_notes TEXT
)
RETURNS public.patient_visits
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_next_num INTEGER;
  v_row public.patient_visits;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(p_patient_id::text));

  SELECT COALESCE(MAX(visit_number), 0) + 1
  INTO v_next_num
  FROM public.patient_visits
  WHERE patient_id = p_patient_id;

  INSERT INTO public.patient_visits (
    patient_id, visit_number, disease_name, disease_stage, visit_date, doctor_id, medical_notes
  )
  VALUES (
    p_patient_id, v_next_num, trim(p_disease_name), trim(p_disease_stage), COALESCE(p_visit_date, now()), p_doctor_id, p_medical_notes
  )
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- 6. TABLE: patient_media
CREATE TABLE IF NOT EXISTS public.patient_media (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES public.patients(id) ON DELETE RESTRICT,
  visit_id UUID NOT NULL REFERENCES public.patient_visits(id) ON DELETE RESTRICT,
  file_id UUID UNIQUE NOT NULL REFERENCES public.files(id) ON DELETE RESTRICT,
  media_type TEXT NOT NULL CHECK (media_type IN ('photo', 'video')),
  original_filename TEXT NOT NULL,
  uploaded_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_patient_media_patient
  ON public.patient_media (patient_id, uploaded_at DESC);

CREATE INDEX IF NOT EXISTS idx_patient_media_visit
  ON public.patient_media (visit_id, uploaded_at DESC);

CREATE INDEX IF NOT EXISTS idx_patient_media_type
  ON public.patient_media (media_type);

-- 7. Row Level Security on patients, patient_visits, patient_media
ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_media ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.patients FORCE ROW LEVEL SECURITY;
ALTER TABLE public.patient_visits FORCE ROW LEVEL SECURITY;
ALTER TABLE public.patient_media FORCE ROW LEVEL SECURITY;

-- Patients RLS
DROP POLICY IF EXISTS patients_select_clinical ON public.patients;
CREATE POLICY patients_select_clinical ON public.patients
  FOR SELECT USING (public.is_clinical_staff());

DROP POLICY IF EXISTS patients_insert_clinical ON public.patients;
CREATE POLICY patients_insert_clinical ON public.patients
  FOR INSERT WITH CHECK (
    public.is_clinical_staff()
    AND created_by = public.current_profile_id()
  );

DROP POLICY IF EXISTS patients_update_clinical ON public.patients;
CREATE POLICY patients_update_clinical ON public.patients
  FOR UPDATE USING (public.is_clinical_staff())
  WITH CHECK (public.is_clinical_staff());

DROP POLICY IF EXISTS patients_delete_admin_only ON public.patients;
CREATE POLICY patients_delete_admin_only ON public.patients
  FOR DELETE USING (public.is_admin());

-- Patient Visits RLS
DROP POLICY IF EXISTS patient_visits_select_clinical ON public.patient_visits;
CREATE POLICY patient_visits_select_clinical ON public.patient_visits
  FOR SELECT USING (public.is_clinical_staff());

DROP POLICY IF EXISTS patient_visits_insert_clinical ON public.patient_visits;
CREATE POLICY patient_visits_insert_clinical ON public.patient_visits
  FOR INSERT WITH CHECK (
    public.is_clinical_staff()
    AND doctor_id = public.current_profile_id()
  );

DROP POLICY IF EXISTS patient_visits_update_clinical ON public.patient_visits;
CREATE POLICY patient_visits_update_clinical ON public.patient_visits
  FOR UPDATE USING (public.is_clinical_staff())
  WITH CHECK (public.is_clinical_staff());

DROP POLICY IF EXISTS patient_visits_delete_admin_only ON public.patient_visits;
CREATE POLICY patient_visits_delete_admin_only ON public.patient_visits
  FOR DELETE USING (public.is_admin());

-- Patient Media RLS
DROP POLICY IF EXISTS patient_media_select_clinical ON public.patient_media;
CREATE POLICY patient_media_select_clinical ON public.patient_media
  FOR SELECT USING (public.is_clinical_staff());

DROP POLICY IF EXISTS patient_media_insert_clinical ON public.patient_media;
CREATE POLICY patient_media_insert_clinical ON public.patient_media
  FOR INSERT WITH CHECK (
    public.is_clinical_staff()
    AND uploaded_by = public.current_profile_id()
  );

DROP POLICY IF EXISTS patient_media_delete_owner_or_admin ON public.patient_media;
CREATE POLICY patient_media_delete_owner_or_admin ON public.patient_media
  FOR DELETE USING (
    public.is_admin()
    OR (public.is_clinical_staff() AND uploaded_by = public.current_profile_id())
  );

-- 8. Prevent tampering with visit_number or patient_id on existing visits
CREATE OR REPLACE FUNCTION public.prevent_visit_identity_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.patient_id IS DISTINCT FROM OLD.patient_id OR NEW.visit_number IS DISTINCT FROM OLD.visit_number THEN
    RAISE EXCEPTION 'Forbidden: visit patient_id and visit_number are immutable';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_patient_visits_immutable_identity ON public.patient_visits;
CREATE TRIGGER trg_patient_visits_immutable_identity
  BEFORE UPDATE ON public.patient_visits
  FOR EACH ROW EXECUTE FUNCTION public.prevent_visit_identity_change();

-- 9. Extend reserve_upload_session with p_scope ('SHARED' | 'PATIENT')
DROP FUNCTION IF EXISTS public.reserve_upload_session(UUID, UUID, TEXT, TEXT, BIGINT, TEXT, TIMESTAMPTZ);

CREATE OR REPLACE FUNCTION public.reserve_upload_session(
  p_session_id UUID,
  p_member_id UUID,
  p_file_name TEXT,
  p_object_key TEXT,
  p_file_size_bytes BIGINT,
  p_idempotency_key TEXT,
  p_expires_at TIMESTAMPTZ,
  p_scope TEXT DEFAULT 'SHARED'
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
  v_scope TEXT := CASE WHEN p_scope = 'PATIENT' THEN 'PATIENT' ELSE 'SHARED' END;
BEGIN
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
    id, member_id, file_name, object_key, upload_status, file_size_bytes, idempotency_key, expires_at, scope
  ) VALUES (
    p_session_id, p_member_id, p_file_name, p_object_key, 'INITIATED', p_file_size_bytes, p_idempotency_key, p_expires_at, v_scope
  );

  RETURN QUERY SELECT TRUE, 'OK', p_session_id;
END;
$$;
