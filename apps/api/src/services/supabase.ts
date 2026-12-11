import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AppConfig } from '../config/env.js';
import { HttpError } from '../lib/errors.js';
import type {
  AccountStatus,
  ActivityLogRecord,
  AuthAdminPort,
  DatabasePort,
  FileQueryOptions,
  FileRecord,
  FileScope,
  InvitationRecord,
  PatientDetailRecord,
  PatientMediaRecord,
  PatientQueryOptions,
  PatientRecord,
  PatientSummaryRecord,
  PatientVisitRecord,
  ProfileRecord,
  StorageSettingsRecord,
  UploadSessionRecord,
  UserRole,
} from './ports.js';

function mapProfile(row: Record<string, unknown>): ProfileRecord {
  return {
    id: String(row.id),
    authUserId: String(row.auth_user_id),
    fullName: String(row.full_name),
    email: String(row.email),
    role: row.role as UserRole,
    status: row.status as AccountStatus,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapFile(row: Record<string, unknown>): FileRecord {
  const uploader = row.uploader as { full_name?: string } | null | undefined;
  return {
    id: String(row.id),
    originalFileName: String(row.original_file_name),
    objectKey: String(row.object_key),
    mimeType: String(row.mime_type),
    fileExtension: String(row.file_extension),
    fileSizeBytes: Number(row.file_size_bytes),
    uploadedBy: String(row.uploaded_by),
    uploaderName: uploader?.full_name ?? 'Team Member',
    uploadStatus: row.upload_status as FileRecord['uploadStatus'],
    scope: (row.scope as FileScope) ?? 'SHARED',
    checksum: row.checksum ? String(row.checksum) : null,
    description: row.description ? String(row.description) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    deletedAt: row.deleted_at ? String(row.deleted_at) : null,
  };
}

function mapSession(row: Record<string, unknown>): UploadSessionRecord {
  return {
    id: String(row.id),
    memberId: String(row.member_id),
    fileName: String(row.file_name),
    objectKey: String(row.object_key),
    uploadStatus: row.upload_status as UploadSessionRecord['uploadStatus'],
    scope: (row.scope as FileScope) ?? 'SHARED',
    fileSizeBytes: Number(row.file_size_bytes),
    idempotencyKey: row.idempotency_key ? String(row.idempotency_key) : null,
    expiresAt: String(row.expires_at),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function createSupabaseClientAdmin(config: AppConfig): SupabaseClient | null {
  if (!config.SUPABASE_URL || !config.SUPABASE_SERVICE_ROLE_KEY) {
    return null;
  }
  return createClient(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export class SupabaseAuthAdapter implements AuthAdminPort {
  constructor(private readonly client: SupabaseClient | null) {}

  private requireClient(): SupabaseClient {
    if (!this.client) {
      throw new HttpError(503, 'SUPABASE_UNCONFIGURED', 'Supabase Auth service is not configured.');
    }
    return this.client;
  }

  async verifyAccessToken(token: string): Promise<{ authUserId: string; email: string } | null> {
    const client = this.requireClient();
    const { data, error } = await client.auth.getUser(token);
    if (error || !data.user) return null;
    return {
      authUserId: data.user.id,
      email: (data.user.email ?? '').toLowerCase(),
    };
  }

  async createUser(input: {
    email: string;
    password: string;
    fullName: string;
    emailConfirm?: boolean;
  }): Promise<{ authUserId: string }> {
    const client = this.requireClient();
    const { data, error } = await client.auth.admin.createUser({
      email: input.email.toLowerCase().trim(),
      password: input.password,
      email_confirm: input.emailConfirm ?? true,
      user_metadata: { full_name: input.fullName },
    });
    if (error || !data.user) {
      throw new HttpError(400, 'AUTH_CREATE_FAILED', error?.message ?? 'Failed to create auth user.');
    }
    return { authUserId: data.user.id };
  }

  async inviteUserByEmail(input: {
    email: string;
    fullName: string;
    redirectTo?: string;
  }): Promise<{ authUserId: string }> {
    const client = this.requireClient();
    const { data, error } = await client.auth.admin.inviteUserByEmail(
      input.email.toLowerCase().trim(),
      {
        data: { full_name: input.fullName },
        ...(input.redirectTo ? { redirectTo: input.redirectTo } : {}),
      },
    );
    if (error || !data.user) {
      throw new HttpError(400, 'AUTH_INVITE_FAILED', error?.message ?? 'Failed to invite user.');
    }
    return { authUserId: data.user.id };
  }

  async generateRecoveryLink(email: string): Promise<{ actionLink: string | null }> {
    const client = this.requireClient();
    const { data, error } = await client.auth.admin.generateLink({
      type: 'recovery',
      email: email.toLowerCase().trim(),
    });
    if (error) {
      throw new HttpError(400, 'AUTH_RECOVERY_FAILED', error.message);
    }
    return { actionLink: data.properties?.action_link ?? null };
  }

  async revokeUserSessions(authUserId: string): Promise<void> {
    const client = this.requireClient();
    await client.auth.admin.signOut(authUserId, 'global').catch(() => undefined);
  }
}

export class SupabaseDatabaseAdapter implements DatabasePort {
  constructor(private readonly client: SupabaseClient | null) {}

  private requireClient(): SupabaseClient {
    if (!this.client) {
      throw new HttpError(503, 'DATABASE_UNCONFIGURED', 'Supabase PostgreSQL is not configured.');
    }
    return this.client;
  }

  async checkHealth(): Promise<'healthy' | 'unconfigured' | 'error'> {
    if (!this.client) return 'unconfigured';
    const { error } = await this.client.from('storage_settings').select('id').limit(1);
    return error ? 'error' : 'healthy';
  }

  async countAdmins(): Promise<number> {
    const client = this.requireClient();
    const { count, error } = await client
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('role', 'ADMIN');
    if (error) throw new HttpError(500, 'DB_ERROR', error.message);
    return count ?? 0;
  }

  async getProfileByAuthUserId(authUserId: string): Promise<ProfileRecord | null> {
    const client = this.requireClient();
    const { data, error } = await client
      .from('profiles')
      .select('*')
      .eq('auth_user_id', authUserId)
      .maybeSingle();
    if (error) throw new HttpError(500, 'DB_ERROR', error.message);
    return data ? mapProfile(data) : null;
  }

  async getProfileById(id: string): Promise<ProfileRecord | null> {
    const client = this.requireClient();
    const { data, error } = await client.from('profiles').select('*').eq('id', id).maybeSingle();
    if (error) throw new HttpError(500, 'DB_ERROR', error.message);
    return data ? mapProfile(data) : null;
  }

  async getProfileByEmail(email: string): Promise<ProfileRecord | null> {
    const client = this.requireClient();
    const { data, error } = await client
      .from('profiles')
      .select('*')
      .eq('email', email.toLowerCase().trim())
      .maybeSingle();
    if (error) throw new HttpError(500, 'DB_ERROR', error.message);
    return data ? mapProfile(data) : null;
  }

  async createProfile(input: {
    authUserId: string;
    fullName: string;
    email: string;
    role: UserRole;
    status: AccountStatus;
  }): Promise<ProfileRecord> {
    const client = this.requireClient();
    const { data, error } = await client
      .from('profiles')
      .insert({
        auth_user_id: input.authUserId,
        full_name: input.fullName.trim(),
        email: input.email.toLowerCase().trim(),
        role: input.role,
        status: input.status,
      })
      .select('*')
      .single();
    if (error || !data) {
      throw new HttpError(400, 'PROFILE_CREATE_FAILED', error?.message ?? 'Failed to create profile.');
    }
    return mapProfile(data);
  }

  async updateProfile(
    id: string,
    patch: Partial<Pick<ProfileRecord, 'fullName' | 'role' | 'status'>>,
  ): Promise<ProfileRecord> {
    const client = this.requireClient();
    const payload: Record<string, unknown> = {};
    if (patch.fullName !== undefined) payload.full_name = patch.fullName.trim();
    if (patch.role !== undefined) payload.role = patch.role;
    if (patch.status !== undefined) payload.status = patch.status;

    const { data, error } = await client
      .from('profiles')
      .update(payload)
      .eq('id', id)
      .select('*')
      .single();
    if (error || !data) {
      throw new HttpError(404, 'PROFILE_NOT_FOUND', error?.message ?? 'Member not found.');
    }
    return mapProfile(data);
  }

  async listProfiles(input: { page: number; pageSize: number; activeOnly?: boolean }) {
    const client = this.requireClient();
    const from = (input.page - 1) * input.pageSize;
    const to = from + input.pageSize - 1;
    let query = client
      .from('profiles')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(from, to);

    if (input.activeOnly) {
      query = query.eq('status', 'ACTIVE');
    }
    const { data, count, error } = await query;
    if (error) throw new HttpError(500, 'DB_ERROR', error.message);
    return {
      items: (data ?? []).map((row) => mapProfile(row as Record<string, unknown>)),
      totalCount: count ?? 0,
    };
  }

  async getMemberStats() {
    const client = this.requireClient();
    const [{ count: total }, { count: active }, { count: inactive }] = await Promise.all([
      client.from('profiles').select('id', { count: 'exact', head: true }),
      client.from('profiles').select('id', { count: 'exact', head: true }).eq('status', 'ACTIVE'),
      client.from('profiles').select('id', { count: 'exact', head: true }).neq('status', 'ACTIVE'),
    ]);
    return {
      total: total ?? 0,
      active: active ?? 0,
      inactive: inactive ?? 0,
    };
  }

  async createInvitation(input: {
    email: string;
    fullName: string | null;
    role: UserRole;
    invitedBy: string;
    expiresAt: string;
  }): Promise<InvitationRecord> {
    const client = this.requireClient();
    const { data, error } = await client
      .from('invitations')
      .insert({
        email: input.email.toLowerCase().trim(),
        full_name: input.fullName,
        role: input.role,
        invitation_status: 'PENDING',
        invited_by: input.invitedBy,
        expires_at: input.expiresAt,
      })
      .select('*')
      .single();
    if (error || !data) throw new HttpError(400, 'INVITE_ERROR', error?.message ?? 'Invite failed.');
    return {
      id: String(data.id),
      email: String(data.email),
      fullName: data.full_name ? String(data.full_name) : null,
      role: data.role as UserRole,
      invitationStatus: data.invitation_status as InvitationRecord['invitationStatus'],
      invitedBy: String(data.invited_by),
      expiresAt: String(data.expires_at),
      createdAt: String(data.created_at),
    };
  }

  async listInvitations(page: number, pageSize: number) {
    const client = this.requireClient();
    const from = (page - 1) * pageSize;
    const to = from + pageSize - 1;
    const { data, count, error } = await client
      .from('invitations')
      .select('*', { count: 'exact' })
      .order('created_at', { ascending: false })
      .range(from, to);
    if (error) throw new HttpError(500, 'DB_ERROR', error.message);
    return {
      items: (data ?? []).map((row) => ({
        id: String(row.id),
        email: String(row.email),
        fullName: row.full_name ? String(row.full_name) : null,
        role: row.role as UserRole,
        invitationStatus: row.invitation_status as InvitationRecord['invitationStatus'],
        invitedBy: String(row.invited_by),
        expiresAt: String(row.expires_at),
        createdAt: String(row.created_at),
      })),
      totalCount: count ?? 0,
    };
  }

  async getStorageUsage() {
    const client = this.requireClient();
    const { data, error } = await client.rpc('get_storage_usage_summary').single();
    if (error || !data) {
      throw new HttpError(500, 'DB_ERROR', error?.message ?? 'Failed to read storage usage.');
    }
    const row = data as Record<string, unknown>;
    return {
      usedBytes: Number(row.used_bytes ?? 0),
      pendingBytes: Number(row.pending_bytes ?? 0),
      settings: {
        maxStorageBytes: Number(row.max_storage_bytes),
        warningThreshold: Number(row.warning_threshold),
        maxFileSizeBytes: Number(row.max_file_size_bytes),
        maxDailyUploadBytes: Number(row.max_daily_upload_bytes),
        maxConcurrentUploads: Number(row.max_concurrent_uploads),
        allowedExtensions: (row.allowed_extensions as string[]) ?? [],
        updatedAt: new Date().toISOString(),
      },
    };
  }

  async updateStorageSettings(
    patch: Partial<Omit<StorageSettingsRecord, 'updatedAt'>>,
  ): Promise<StorageSettingsRecord> {
    const client = this.requireClient();
    const payload: Record<string, unknown> = {};
    if (patch.maxStorageBytes !== undefined) payload.max_storage_bytes = patch.maxStorageBytes;
    if (patch.warningThreshold !== undefined) payload.warning_threshold = patch.warningThreshold;
    if (patch.maxFileSizeBytes !== undefined) payload.max_file_size_bytes = patch.maxFileSizeBytes;
    if (patch.maxDailyUploadBytes !== undefined) {
      payload.max_daily_upload_bytes = patch.maxDailyUploadBytes;
    }
    if (patch.maxConcurrentUploads !== undefined) {
      payload.max_concurrent_uploads = patch.maxConcurrentUploads;
    }
    if (patch.allowedExtensions !== undefined) payload.allowed_extensions = patch.allowedExtensions;

    const { data, error } = await client
      .from('storage_settings')
      .update(payload)
      .eq('singleton_key', true)
      .select('*')
      .single();
    if (error || !data) {
      throw new HttpError(400, 'SETTINGS_UPDATE_FAILED', error?.message ?? 'Failed to update.');
    }
    return {
      maxStorageBytes: Number(data.max_storage_bytes),
      warningThreshold: Number(data.warning_threshold),
      maxFileSizeBytes: Number(data.max_file_size_bytes),
      maxDailyUploadBytes: Number(data.max_daily_upload_bytes),
      maxConcurrentUploads: Number(data.max_concurrent_uploads),
      allowedExtensions: (data.allowed_extensions as string[]) ?? [],
      updatedAt: String(data.updated_at),
    };
  }

  async reserveUploadSession(input: {
    sessionId: string;
    memberId: string;
    fileName: string;
    objectKey: string;
    fileSizeBytes: number;
    idempotencyKey: string | null;
    expiresAt: string;
    scope?: FileScope;
  }) {
    const client = this.requireClient();
    const { data, error } = await client
      .rpc('reserve_upload_session', {
        p_session_id: input.sessionId,
        p_member_id: input.memberId,
        p_file_name: input.fileName,
        p_object_key: input.objectKey,
        p_file_size_bytes: input.fileSizeBytes,
        p_idempotency_key: input.idempotencyKey,
        p_expires_at: input.expiresAt,
        p_scope: input.scope ?? 'SHARED',
      })
      .single();
    if (error || !data) {
      throw new HttpError(500, 'DB_ERROR', error?.message ?? 'Upload reservation failed.');
    }
    const row = data as { allowed: boolean; reason: string; session_id: string | null };
    return {
      allowed: row.allowed,
      reason: row.reason,
      sessionId: row.session_id,
    };
  }

  async getUploadSessionById(id: string): Promise<UploadSessionRecord | null> {
    const client = this.requireClient();
    const { data, error } = await client
      .from('upload_sessions')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw new HttpError(500, 'DB_ERROR', error.message);
    return data ? mapSession(data) : null;
  }

  async updateUploadSessionStatus(
    id: string,
    status: UploadSessionRecord['uploadStatus'],
  ): Promise<UploadSessionRecord> {
    const client = this.requireClient();
    const { data, error } = await client
      .from('upload_sessions')
      .update({ upload_status: status })
      .eq('id', id)
      .select('*')
      .single();
    if (error || !data) throw new HttpError(404, 'SESSION_NOT_FOUND', 'Upload session not found.');
    return mapSession(data);
  }

  async cleanupExpiredUploadSessions(): Promise<UploadSessionRecord[]> {
    const client = this.requireClient();
    const { data, error } = await client
      .from('upload_sessions')
      .update({ upload_status: 'FAILED' })
      .in('upload_status', ['INITIATED', 'UPLOADING'])
      .lt('expires_at', new Date().toISOString())
      .select('*');
    if (error) throw new HttpError(500, 'DB_ERROR', error.message);
    return (data ?? []).map((row) => mapSession(row as Record<string, unknown>));
  }

  async createFile(input: {
    id: string;
    originalFileName: string;
    objectKey: string;
    mimeType: string;
    fileExtension: string;
    fileSizeBytes: number;
    uploadedBy: string;
    scope?: FileScope;
    checksum?: string | null;
    description?: string | null;
  }): Promise<FileRecord> {
    const client = this.requireClient();
    const { data, error } = await client
      .from('files')
      .insert({
        id: input.id,
        original_file_name: input.originalFileName,
        object_key: input.objectKey,
        mime_type: input.mimeType,
        file_extension: input.fileExtension,
        file_size_bytes: input.fileSizeBytes,
        uploaded_by: input.uploadedBy,
        upload_status: 'COMPLETED',
        scope: input.scope ?? 'SHARED',
        checksum: input.checksum ?? null,
        description: input.description ?? null,
      })
      .select('*, uploader:profiles!files_uploaded_by_fkey(full_name)')
      .single();
    if (error || !data) throw new HttpError(400, 'FILE_CREATE_FAILED', error?.message ?? 'Failed.');
    return mapFile(data as Record<string, unknown>);
  }

  async getFileById(id: string): Promise<FileRecord | null> {
    const client = this.requireClient();
    const { data, error } = await client
      .from('files')
      .select('*, uploader:profiles!files_uploaded_by_fkey(full_name)')
      .eq('id', id)
      .is('deleted_at', null)
      .maybeSingle();
    if (error) throw new HttpError(500, 'DB_ERROR', error.message);
    return data ? mapFile(data as Record<string, unknown>) : null;
  }

  async listFiles(options: FileQueryOptions) {
    const client = this.requireClient();
    const from = (options.page - 1) * options.pageSize;
    const to = from + options.pageSize - 1;

    let query = client
      .from('files')
      .select('*, uploader:profiles!files_uploaded_by_fkey(full_name)', { count: 'exact' })
      .is('deleted_at', null)
      .eq('upload_status', 'COMPLETED')
      .eq('scope', options.scope ?? 'SHARED');

    if (options.extensions && options.extensions.length > 0) {
      query = query.in('file_extension', options.extensions);
    }
    if (options.uploadedBy) {
      query = query.eq('uploaded_by', options.uploadedBy);
    }
    if (options.dateFrom) {
      query = query.gte('created_at', new Date(options.dateFrom).toISOString());
    }
    if (options.recentOnly) {
      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
      query = query.gte('created_at', sevenDaysAgo);
    }
    if (options.search) {
      const safe = options.search.replace(/[%_]/g, '');
      query = query.ilike('original_file_name', `%${safe}%`);
    }

    switch (options.sort) {
      case 'oldest':
        query = query.order('created_at', { ascending: true });
        break;
      case 'name':
        query = query.order('original_file_name', { ascending: true });
        break;
      case 'size':
        query = query.order('file_size_bytes', { ascending: false });
        break;
      case 'newest':
      default:
        query = query.order('created_at', { ascending: false });
        break;
    }

    const { data, count, error } = await query.range(from, to);
    if (error) throw new HttpError(500, 'DB_ERROR', error.message);
    return {
      items: (data ?? []).map((row) => mapFile(row as Record<string, unknown>)),
      totalCount: count ?? 0,
    };
  }

  async softDeleteFile(id: string): Promise<void> {
    const client = this.requireClient();
    const { error } = await client
      .from('files')
      .update({ deleted_at: new Date().toISOString(), upload_status: 'DELETED' })
      .eq('id', id);
    if (error) throw new HttpError(500, 'DB_ERROR', error.message);
  }

  async getFileStats() {
    const client = this.requireClient();
    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);

    const [{ count: totalFiles }, { count: uploadedToday }, { data: sizeRows }] = await Promise.all([
      client
        .from('files')
        .select('id', { count: 'exact', head: true })
        .is('deleted_at', null)
        .eq('upload_status', 'COMPLETED'),
      client
        .from('files')
        .select('id', { count: 'exact', head: true })
        .is('deleted_at', null)
        .gte('created_at', todayStart.toISOString()),
      client.rpc('get_storage_usage_summary').single(),
    ]);

    return {
      totalFiles: totalFiles ?? 0,
      uploadedToday: uploadedToday ?? 0,
      totalUploadBytes: Number((sizeRows as { used_bytes?: number } | null)?.used_bytes ?? 0),
    };
  }

  async recordActivity(input: {
    memberId: string;
    fileId?: string | null;
    actionType: string;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    const client = this.requireClient();
    await client.from('activity_logs').insert({
      member_id: input.memberId,
      file_id: input.fileId ?? null,
      action_type: input.actionType,
      metadata: input.metadata ?? {},
    });
  }

  async listActivity(input: {
    page: number;
    pageSize: number;
    memberId?: string;
    actionType?: string;
  }) {
    const client = this.requireClient();
    const from = (input.page - 1) * input.pageSize;
    const to = from + input.pageSize - 1;
    let query = client
      .from('activity_logs')
      .select(
        '*, member:profiles!activity_logs_member_id_fkey(full_name), file:files!activity_logs_file_id_fkey(original_file_name)',
        { count: 'exact' },
      )
      .order('created_at', { ascending: false })
      .range(from, to);

    if (input.memberId) query = query.eq('member_id', input.memberId);
    if (input.actionType) query = query.eq('action_type', input.actionType);

    const { data, count, error } = await query;
    if (error) throw new HttpError(500, 'DB_ERROR', error.message);

    return {
      items: (data ?? []).map((row) => {
        const r = row as Record<string, unknown>;
        const member = r.member as { full_name?: string } | null | undefined;
        const file = r.file as { original_file_name?: string } | null | undefined;
        return {
          id: String(r.id),
          memberId: String(r.member_id),
          memberName: member?.full_name ?? 'Member',
          fileId: r.file_id ? String(r.file_id) : null,
          fileName: file?.original_file_name ?? null,
          actionType: String(r.action_type),
          metadata: (r.metadata as Record<string, unknown>) ?? {},
          createdAt: String(r.created_at),
        } satisfies ActivityLogRecord;
      }),
      totalCount: count ?? 0,
    };
  }

  async getDownloadStats() {
    const client = this.requireClient();
    const { data, count, error } = await client
      .from('activity_logs')
      .select('metadata', { count: 'exact' })
      .eq('action_type', 'FILE_DOWNLOADED')
      .limit(1000);
    if (error) return { totalDownloadsCount: 0, totalDownloadBytes: 0 };
    const totalDownloadBytes = (data ?? []).reduce((sum, item) => {
      const size = Number((item.metadata as { fileSizeBytes?: number } | null)?.fileSizeBytes ?? 0);
      return sum + (Number.isFinite(size) ? size : 0);
    }, 0);
    return {
      totalDownloadsCount: count ?? 0,
      totalDownloadBytes,
    };
  }

  // --- Patient Records Module ---
  private mapPatientRow(row: Record<string, unknown>): PatientRecord {
    return {
      id: String(row.id),
      patientName: String(row.patient_name),
      patientReferenceId: String(row.patient_reference_id),
      referenceInfo: row.reference_info ? String(row.reference_info) : null,
      consentRecorded: Boolean(row.consent_recorded ?? true),
      createdBy: String(row.created_by),
      status: (row.status as 'ACTIVE' | 'ARCHIVED') ?? 'ACTIVE',
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  async getPatientDashboardSummary() {
    const client = this.requireClient();
    const [{ count: totalPatients }, { count: totalVisits }, { count: totalPhotos }, { count: totalVideos }, activityRes] =
      await Promise.all([
        client.from('patients').select('id', { count: 'exact', head: true }).eq('status', 'ACTIVE'),
        client.from('patient_visits').select('id', { count: 'exact', head: true }),
        client.from('patient_media').select('id', { count: 'exact', head: true }).eq('media_type', 'photo'),
        client.from('patient_media').select('id', { count: 'exact', head: true }).eq('media_type', 'video'),
        client
          .from('activity_logs')
          .select(
            '*, member:profiles!activity_logs_member_id_fkey(full_name), file:files!activity_logs_file_id_fkey(original_file_name)',
          )
          .like('action_type', 'PATIENT_%')
          .order('created_at', { ascending: false })
          .limit(10),
      ]);

    const recentActivity: ActivityLogRecord[] = (activityRes.data ?? []).map((row) => {
      const r = row as Record<string, unknown>;
      const member = r.member as { full_name?: string } | null | undefined;
      const file = r.file as { original_file_name?: string } | null | undefined;
      return {
        id: String(r.id),
        memberId: String(r.member_id),
        memberName: member?.full_name ?? 'Doctor',
        fileId: r.file_id ? String(r.file_id) : null,
        fileName: file?.original_file_name ?? null,
        actionType: String(r.action_type),
        metadata: (r.metadata as Record<string, unknown>) ?? {},
        createdAt: String(r.created_at),
      };
    });

    return {
      totalPatients: totalPatients ?? 0,
      totalVisits: totalVisits ?? 0,
      totalPhotos: totalPhotos ?? 0,
      totalVideos: totalVideos ?? 0,
      recentActivity,
    };
  }

  async listPatients(options: PatientQueryOptions) {
    const client = this.requireClient();
    let query = client
      .from('patients')
      .select(
        `*,
        visits:patient_visits(id, visit_number, disease_name, disease_stage, visit_date),
        media:patient_media(id, media_type)`,
        { count: 'exact' },
      );

    if (options.status) {
      query = query.eq('status', options.status);
    } else {
      query = query.eq('status', 'ACTIVE');
    }

    if (options.search) {
      const safe = options.search.replace(/[,%()]/g, '').trim();
      if (safe) {
        query = query.or(`patient_name.ilike.%${safe}%,patient_reference_id.ilike.%${safe}%`);
      }
    }

    const { data, count, error } = await query.order('created_at', { ascending: false });
    if (error) throw new HttpError(500, 'DB_ERROR', error.message);

    let items: PatientSummaryRecord[] = (data ?? []).map((row) => {
      const r = row as Record<string, unknown>;
      const visits = ((r.visits as Array<Record<string, unknown>>) ?? []).slice().sort(
        (a, b) => new Date(String(b.visit_date)).getTime() - new Date(String(a.visit_date)).getTime(),
      );
      const media = (r.media as Array<Record<string, unknown>>) ?? [];
      const latest = visits[0];
      return {
        ...this.mapPatientRow(r),
        latestVisitDate: latest ? String(latest.visit_date) : null,
        latestDiseaseName: latest ? String(latest.disease_name) : null,
        latestDiseaseStage: latest ? String(latest.disease_stage) : null,
        totalVisits: visits.length,
        totalPhotos: media.filter((m) => m.media_type === 'photo').length,
        totalVideos: media.filter((m) => m.media_type === 'video').length,
      };
    });

    if (options.disease) {
      const dQuery = options.disease.toLowerCase().trim();
      items = items.filter((p) => (p.latestDiseaseName ?? '').toLowerCase().includes(dQuery));
    }

    switch (options.sort) {
      case 'name':
        items.sort((a, b) => a.patientName.localeCompare(b.patientName));
        break;
      case 'media':
        items.sort(
          (a, b) => b.totalPhotos + b.totalVideos - (a.totalPhotos + a.totalVideos),
        );
        break;
      case 'latest_visit':
        items.sort((a, b) => {
          const da = a.latestVisitDate ? new Date(a.latestVisitDate).getTime() : 0;
          const dbTime = b.latestVisitDate ? new Date(b.latestVisitDate).getTime() : 0;
          return dbTime - da;
        });
        break;
      case 'newest':
      default:
        break;
    }

    const totalCount = items.length || (count ?? 0);
    const start = (options.page - 1) * options.pageSize;
    return {
      items: items.slice(start, start + options.pageSize),
      totalCount: options.disease ? items.length : (count ?? items.length),
    };
  }

  async getPatientById(id: string): Promise<PatientRecord | null> {
    const client = this.requireClient();
    const { data, error } = await client.from('patients').select('*').eq('id', id).maybeSingle();
    if (error) throw new HttpError(500, 'DB_ERROR', error.message);
    return data ? this.mapPatientRow(data as Record<string, unknown>) : null;
  }

  async getPatientByReferenceId(referenceId: string): Promise<PatientRecord | null> {
    const client = this.requireClient();
    const { data, error } = await client
      .from('patients')
      .select('*')
      .ilike('patient_reference_id', referenceId.trim())
      .maybeSingle();
    if (error) throw new HttpError(500, 'DB_ERROR', error.message);
    return data ? this.mapPatientRow(data as Record<string, unknown>) : null;
  }

  async createPatient(input: {
    patientName: string;
    patientReferenceId: string;
    referenceInfo?: string | null;
    consentRecorded?: boolean;
    createdBy: string;
  }): Promise<PatientRecord> {
    const client = this.requireClient();
    const { data, error } = await client
      .from('patients')
      .insert({
        patient_name: input.patientName.trim(),
        patient_reference_id: input.patientReferenceId.trim(),
        reference_info: input.referenceInfo ?? null,
        consent_recorded: input.consentRecorded ?? true,
        created_by: input.createdBy,
      })
      .select('*')
      .single();
    if (error || !data) {
      if (error?.code === '23505') {
        throw new HttpError(409, 'PATIENT_ID_EXISTS', 'A patient folder with this Patient ID already exists.');
      }
      throw new HttpError(400, 'PATIENT_CREATE_FAILED', error?.message ?? 'Failed to create patient.');
    }
    return this.mapPatientRow(data as Record<string, unknown>);
  }

  async updatePatient(
    id: string,
    patch: Partial<Pick<PatientRecord, 'patientName' | 'referenceInfo' | 'status'>>,
  ): Promise<PatientRecord> {
    const client = this.requireClient();
    const payload: Record<string, unknown> = {};
    if (patch.patientName !== undefined) payload.patient_name = patch.patientName.trim();
    if (patch.referenceInfo !== undefined) payload.reference_info = patch.referenceInfo;
    if (patch.status !== undefined) payload.status = patch.status;

    const { data, error } = await client
      .from('patients')
      .update(payload)
      .eq('id', id)
      .select('*')
      .single();
    if (error || !data) throw new HttpError(404, 'PATIENT_NOT_FOUND', 'Patient not found.');
    return this.mapPatientRow(data as Record<string, unknown>);
  }

  async getPatientDetail(id: string): Promise<PatientDetailRecord | null> {
    const client = this.requireClient();
    const patient = await this.getPatientById(id);
    if (!patient) return null;

    const [{ data: visitRows, error: visitErr }, { data: mediaRows, error: mediaErr }] =
      await Promise.all([
        client
          .from('patient_visits')
          .select('*, doctor:profiles!patient_visits_doctor_id_fkey(full_name)')
          .eq('patient_id', id)
          .order('visit_number', { ascending: true }),
        client
          .from('patient_media')
          .select(
            '*, uploader:profiles!patient_media_uploaded_by_fkey(full_name), file:files!patient_media_file_id_fkey(mime_type, file_extension, file_size_bytes, deleted_at)',
          )
          .eq('patient_id', id)
          .order('uploaded_at', { ascending: true }),
      ]);

    if (visitErr) throw new HttpError(500, 'DB_ERROR', visitErr.message);
    if (mediaErr) throw new HttpError(500, 'DB_ERROR', mediaErr.message);

    const mediaByVisit = new Map<string, PatientMediaRecord[]>();
    let totalPhotos = 0;
    let totalVideos = 0;

    for (const row of mediaRows ?? []) {
      const r = row as Record<string, unknown>;
      const file = r.file as
        | { mime_type?: string; file_extension?: string; file_size_bytes?: number; deleted_at?: string | null }
        | null
        | undefined;
      if (file?.deleted_at) continue;
      const uploader = r.uploader as { full_name?: string } | null | undefined;
      const mediaType = r.media_type as 'photo' | 'video';
      if (mediaType === 'photo') totalPhotos += 1;
      else totalVideos += 1;

      const item: PatientMediaRecord = {
        id: String(r.id),
        patientId: String(r.patient_id),
        visitId: String(r.visit_id),
        fileId: String(r.file_id),
        mediaType,
        originalFilename: String(r.original_filename),
        mimeType: file?.mime_type ?? (mediaType === 'photo' ? 'image/jpeg' : 'video/mp4'),
        fileExtension: file?.file_extension ?? '',
        fileSizeBytes: Number(file?.file_size_bytes ?? 0),
        uploadedBy: String(r.uploaded_by),
        uploaderName: uploader?.full_name ?? 'Doctor',
        uploadedAt: String(r.uploaded_at),
      };
      const list = mediaByVisit.get(item.visitId) ?? [];
      list.push(item);
      mediaByVisit.set(item.visitId, list);
    }

    const visits: PatientVisitRecord[] = (visitRows ?? []).map((row) => {
      const r = row as Record<string, unknown>;
      const doctor = r.doctor as { full_name?: string } | null | undefined;
      const visitId = String(r.id);
      return {
        id: visitId,
        patientId: String(r.patient_id),
        visitNumber: Number(r.visit_number),
        diseaseName: String(r.disease_name),
        diseaseStage: String(r.disease_stage),
        visitDate: String(r.visit_date),
        doctorId: String(r.doctor_id),
        doctorName: doctor?.full_name ?? 'Doctor',
        medicalNotes: r.medical_notes ? String(r.medical_notes) : null,
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
        media: mediaByVisit.get(visitId) ?? [],
      };
    });

    const latestVisit = visits.length > 0 ? visits[visits.length - 1] : undefined;

    return {
      ...patient,
      latestVisitDate: latestVisit ? latestVisit.visitDate : null,
      latestDiseaseName: latestVisit ? latestVisit.diseaseName : null,
      latestDiseaseStage: latestVisit ? latestVisit.diseaseStage : null,
      totalVisits: visits.length,
      totalPhotos,
      totalVideos,
      visits,
    };
  }

  async createPatientVisit(input: {
    patientId: string;
    diseaseName: string;
    diseaseStage: string;
    visitDate?: string;
    doctorId: string;
    medicalNotes?: string | null;
  }): Promise<PatientVisitRecord> {
    const client = this.requireClient();
    const { data, error } = await client
      .rpc('create_patient_visit_atomic', {
        p_patient_id: input.patientId,
        p_disease_name: input.diseaseName,
        p_disease_stage: input.diseaseStage,
        p_visit_date: input.visitDate ?? new Date().toISOString(),
        p_doctor_id: input.doctorId,
        p_medical_notes: input.medicalNotes ?? null,
      })
      .single();

    if (error || !data) {
      throw new HttpError(400, 'VISIT_CREATE_FAILED', error?.message ?? 'Failed to create visit.');
    }

    const row = data as Record<string, unknown>;
    const doctor = await this.getProfileById(String(row.doctor_id));
    return {
      id: String(row.id),
      patientId: String(row.patient_id),
      visitNumber: Number(row.visit_number),
      diseaseName: String(row.disease_name),
      diseaseStage: String(row.disease_stage),
      visitDate: String(row.visit_date),
      doctorId: String(row.doctor_id),
      doctorName: doctor?.fullName ?? 'Doctor',
      medicalNotes: row.medical_notes ? String(row.medical_notes) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      media: [],
    };
  }

  async getPatientVisitById(id: string): Promise<PatientVisitRecord | null> {
    const client = this.requireClient();
    const { data, error } = await client
      .from('patient_visits')
      .select('*, doctor:profiles!patient_visits_doctor_id_fkey(full_name)')
      .eq('id', id)
      .maybeSingle();
    if (error) throw new HttpError(500, 'DB_ERROR', error.message);
    if (!data) return null;
    const r = data as Record<string, unknown>;
    const doctor = r.doctor as { full_name?: string } | null | undefined;
    return {
      id: String(r.id),
      patientId: String(r.patient_id),
      visitNumber: Number(r.visit_number),
      diseaseName: String(r.disease_name),
      diseaseStage: String(r.disease_stage),
      visitDate: String(r.visit_date),
      doctorId: String(r.doctor_id),
      doctorName: doctor?.full_name ?? 'Doctor',
      medicalNotes: r.medical_notes ? String(r.medical_notes) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      media: [],
    };
  }

  async updatePatientVisit(
    id: string,
    patch: Partial<Pick<PatientVisitRecord, 'diseaseName' | 'diseaseStage' | 'visitDate' | 'medicalNotes'>>,
  ): Promise<PatientVisitRecord> {
    const client = this.requireClient();
    const payload: Record<string, unknown> = {};
    if (patch.diseaseName !== undefined) payload.disease_name = patch.diseaseName.trim();
    if (patch.diseaseStage !== undefined) payload.disease_stage = patch.diseaseStage.trim();
    if (patch.visitDate !== undefined) payload.visit_date = patch.visitDate;
    if (patch.medicalNotes !== undefined) payload.medical_notes = patch.medicalNotes;

    const { data, error } = await client
      .from('patient_visits')
      .update(payload)
      .eq('id', id)
      .select('*, doctor:profiles!patient_visits_doctor_id_fkey(full_name)')
      .single();
    if (error || !data) throw new HttpError(404, 'VISIT_NOT_FOUND', 'Patient visit not found.');
    const r = data as Record<string, unknown>;
    const doctor = r.doctor as { full_name?: string } | null | undefined;
    return {
      id: String(r.id),
      patientId: String(r.patient_id),
      visitNumber: Number(r.visit_number),
      diseaseName: String(r.disease_name),
      diseaseStage: String(r.disease_stage),
      visitDate: String(r.visit_date),
      doctorId: String(r.doctor_id),
      doctorName: doctor?.full_name ?? 'Doctor',
      medicalNotes: r.medical_notes ? String(r.medical_notes) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
      media: [],
    };
  }

  async attachPatientMedia(input: {
    patientId: string;
    visitId: string;
    fileId: string;
    mediaType: 'photo' | 'video';
    originalFilename: string;
    uploadedBy: string;
  }): Promise<PatientMediaRecord> {
    const client = this.requireClient();
    const { data, error } = await client
      .from('patient_media')
      .insert({
        patient_id: input.patientId,
        visit_id: input.visitId,
        file_id: input.fileId,
        media_type: input.mediaType,
        original_filename: input.originalFilename,
        uploaded_by: input.uploadedBy,
      })
      .select(
        '*, uploader:profiles!patient_media_uploaded_by_fkey(full_name), file:files!patient_media_file_id_fkey(mime_type, file_extension, file_size_bytes)',
      )
      .single();

    if (error || !data) {
      throw new HttpError(400, 'MEDIA_ATTACH_FAILED', error?.message ?? 'Failed to attach media.');
    }
    const r = data as Record<string, unknown>;
    const uploader = r.uploader as { full_name?: string } | null | undefined;
    const file = r.file as
      | { mime_type?: string; file_extension?: string; file_size_bytes?: number }
      | null
      | undefined;

    return {
      id: String(r.id),
      patientId: String(r.patient_id),
      visitId: String(r.visit_id),
      fileId: String(r.file_id),
      mediaType: r.media_type as 'photo' | 'video',
      originalFilename: String(r.original_filename),
      mimeType: file?.mime_type ?? (r.media_type === 'photo' ? 'image/jpeg' : 'video/mp4'),
      fileExtension: file?.file_extension ?? '',
      fileSizeBytes: Number(file?.file_size_bytes ?? 0),
      uploadedBy: String(r.uploaded_by),
      uploaderName: uploader?.full_name ?? 'Doctor',
      uploadedAt: String(r.uploaded_at),
    };
  }

  async getPatientMediaById(id: string) {
    const client = this.requireClient();
    const { data, error } = await client
      .from('patient_media')
      .select(
        '*, uploader:profiles!patient_media_uploaded_by_fkey(full_name), file:files!patient_media_file_id_fkey(object_key, mime_type, file_extension, file_size_bytes, deleted_at)',
      )
      .eq('id', id)
      .maybeSingle();

    if (error) throw new HttpError(500, 'DB_ERROR', error.message);
    if (!data) return null;
    const r = data as Record<string, unknown>;
    const file = r.file as
      | { object_key?: string; mime_type?: string; file_extension?: string; file_size_bytes?: number; deleted_at?: string | null }
      | null
      | undefined;
    if (!file || file.deleted_at || !file.object_key) return null;
    const uploader = r.uploader as { full_name?: string } | null | undefined;
    return {
      id: String(r.id),
      patientId: String(r.patient_id),
      visitId: String(r.visit_id),
      fileId: String(r.file_id),
      objectKey: file.object_key,
      mediaType: r.media_type as 'photo' | 'video',
      originalFilename: String(r.original_filename),
      mimeType: file.mime_type ?? 'application/octet-stream',
      fileExtension: file.file_extension ?? '',
      fileSizeBytes: Number(file.file_size_bytes ?? 0),
      uploadedBy: String(r.uploaded_by),
      uploaderName: uploader?.full_name ?? 'Doctor',
      uploadedAt: String(r.uploaded_at),
    };
  }

  async deletePatientMedia(id: string): Promise<void> {
    const client = this.requireClient();
    const { error } = await client.from('patient_media').delete().eq('id', id);
    if (error) throw new HttpError(500, 'DB_ERROR', error.message);
  }
}
