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
  InvitationRecord,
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
      .eq('upload_status', 'COMPLETED');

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
}
