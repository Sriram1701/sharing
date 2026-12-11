import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import { formatStorageUsage, HttpError } from '../lib/errors.js';
import type { AuthAdminPort, DatabasePort, StoragePort } from '../services/ports.js';

const createMemberSchema = z.object({
  fullName: z.string().min(2).max(120),
  email: z.string().email(),
  password: z.string().min(8).max(128),
  role: z.enum(['ADMIN', 'DOCTOR', 'MEMBER']).default('MEMBER'),
});

const inviteMemberSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  email: z.string().email(),
  role: z.enum(['ADMIN', 'DOCTOR', 'MEMBER']).default('MEMBER'),
});

const updateMemberSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  role: z.enum(['ADMIN', 'DOCTOR', 'MEMBER']).optional(),
});

const updateStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'INACTIVE']),
});

const updateStorageSettingsSchema = z.object({
  maxStorageBytes: z.number().int().positive().optional(),
  warningThreshold: z.number().int().min(1).max(100).optional(),
  maxFileSizeBytes: z.number().int().positive().optional(),
  maxDailyUploadBytes: z.number().int().positive().optional(),
  maxConcurrentUploads: z.number().int().min(1).max(20).optional(),
  allowedExtensions: z.array(z.string().min(1).max(16)).min(1).optional(),
});

export function registerAdminRoutes(
  app: FastifyInstance,
  deps: {
    requireAdmin: preHandlerHookHandler;
    auth: AuthAdminPort;
    db: DatabasePort;
    storage: StoragePort;
    frontendOrigin: string;
  },
) {
  app.get('/api/admin/overview', { preHandler: deps.requireAdmin }, async () => {
    const [members, fileStats, usage, downloads, dbHealth, storageHealth] = await Promise.all([
      deps.db.getMemberStats(),
      deps.db.getFileStats(),
      deps.db.getStorageUsage(),
      deps.db.getDownloadStats(),
      deps.db.checkHealth(),
      deps.storage.checkHealth(),
    ]);

    return {
      members,
      files: { total: fileStats.totalFiles, uploadedToday: fileStats.uploadedToday },
      storage: formatStorageUsage({
        usedBytes: usage.usedBytes,
        maxStorageBytes: usage.settings.maxStorageBytes,
        maxFileSizeBytes: usage.settings.maxFileSizeBytes,
        maxDailyUploadBytes: usage.settings.maxDailyUploadBytes,
        maxConcurrentUploads: usage.settings.maxConcurrentUploads,
        allowedExtensions: usage.settings.allowedExtensions,
      }),
      transfers: {
        totalUploadBytes: fileStats.totalUploadBytes,
        totalDownloadBytes: downloads.totalDownloadBytes,
        totalDownloadsCount: downloads.totalDownloadsCount,
      },
      health: {
        database: dbHealth,
        storage: storageHealth,
      },
    };
  });

  app.post('/api/admin/invitations', { preHandler: deps.requireAdmin }, async (request, reply) => {
    const body = inviteMemberSchema.parse(request.body);
    const admin = request.authUser!.profile;
    const email = body.email.toLowerCase().trim();

    const existing = await deps.db.getProfileByEmail(email);
    if (existing) {
      throw new HttpError(409, 'MEMBER_EXISTS', 'A member with this email already exists.');
    }

    const { authUserId } = await deps.auth.inviteUserByEmail({
      email,
      fullName: body.fullName ?? email.split('@')[0] ?? 'Member',
      redirectTo: `${deps.frontendOrigin.split(',')[0]}/login?mode=reset`,
    });

    const profile = await deps.db.createProfile({
      authUserId,
      fullName: body.fullName ?? email.split('@')[0] ?? 'Member',
      email,
      role: body.role,
      status: 'ACTIVE',
    });

    const invitation = await deps.db.createInvitation({
      email,
      fullName: body.fullName ?? null,
      role: body.role,
      invitedBy: admin.id,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    });

    await deps.db.recordActivity({
      memberId: admin.id,
      actionType: 'MEMBER_INVITED',
      metadata: { targetEmail: email, targetMemberId: profile.id },
    });

    return reply.code(201).send({ invitation, member: profile });
  });

  app.get('/api/admin/invitations', { preHandler: deps.requireAdmin }, async (request) => {
    const query = z
      .object({
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(25),
      })
      .parse(request.query);

    const res = await deps.db.listInvitations(query.page, query.pageSize);
    return {
      items: res.items,
      page: query.page,
      pageSize: query.pageSize,
      totalCount: res.totalCount,
      totalPages: Math.max(1, Math.ceil(res.totalCount / query.pageSize)),
    };
  });

  app.post('/api/admin/members', { preHandler: deps.requireAdmin }, async (request, reply) => {
    const body = createMemberSchema.parse(request.body);
    const admin = request.authUser!.profile;
    const email = body.email.toLowerCase().trim();

    const existing = await deps.db.getProfileByEmail(email);
    if (existing) {
      throw new HttpError(409, 'MEMBER_EXISTS', 'A member with this email already exists.');
    }

    const { authUserId } = await deps.auth.createUser({
      email,
      password: body.password,
      fullName: body.fullName,
      emailConfirm: true,
    });

    const member = await deps.db.createProfile({
      authUserId,
      fullName: body.fullName,
      email,
      role: body.role,
      status: 'ACTIVE',
    });

    await deps.db.recordActivity({
      memberId: admin.id,
      actionType: 'MEMBER_CREATED',
      metadata: { targetMemberId: member.id, targetEmail: member.email, role: member.role },
    });

    return reply.code(201).send({ member });
  });

  app.get('/api/admin/members', { preHandler: deps.requireAdmin }, async (request) => {
    const query = z
      .object({
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(50),
      })
      .parse(request.query);

    const res = await deps.db.listProfiles({ page: query.page, pageSize: query.pageSize });
    return {
      items: res.items,
      page: query.page,
      pageSize: query.pageSize,
      totalCount: res.totalCount,
      totalPages: Math.max(1, Math.ceil(res.totalCount / query.pageSize)),
    };
  });

  app.patch('/api/admin/members/:id', { preHandler: deps.requireAdmin }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = updateMemberSchema.parse(request.body);
    const admin = request.authUser!.profile;

    if (id === admin.id && body.role && body.role !== 'ADMIN') {
      throw new HttpError(400, 'CANNOT_DEMOTE_SELF', 'Admin cannot demote their own account.');
    }

    const updated = await deps.db.updateProfile(id, {
      ...(body.fullName !== undefined ? { fullName: body.fullName } : {}),
      ...(body.role !== undefined ? { role: body.role } : {}),
    });

    await deps.db.recordActivity({
      memberId: admin.id,
      actionType: 'MEMBER_ROLE_UPDATED',
      metadata: { targetMemberId: id, ...body },
    });

    return { member: updated };
  });

  app.patch('/api/admin/members/:id/status', { preHandler: deps.requireAdmin }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = updateStatusSchema.parse(request.body);
    const admin = request.authUser!.profile;

    if (id === admin.id && body.status === 'INACTIVE') {
      throw new HttpError(400, 'CANNOT_DEACTIVATE_SELF', 'Admin cannot deactivate their own account.');
    }

    const existing = await deps.db.getProfileById(id);
    if (!existing) {
      throw new HttpError(404, 'MEMBER_NOT_FOUND', 'Member not found.');
    }

    const updated = await deps.db.updateProfile(id, { status: body.status });
    if (body.status === 'INACTIVE') {
      await deps.auth.revokeUserSessions(existing.authUserId);
    }

    await deps.db.recordActivity({
      memberId: admin.id,
      actionType: body.status === 'ACTIVE' ? 'MEMBER_ACTIVATED' : 'MEMBER_DEACTIVATED',
      metadata: { targetMemberId: id, targetEmail: existing.email },
    });

    return { member: updated };
  });

  app.post(
    '/api/admin/members/:id/reset-access',
    { preHandler: deps.requireAdmin },
    async (request) => {
      const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
      const admin = request.authUser!.profile;

      const member = await deps.db.getProfileById(id);
      if (!member) {
        throw new HttpError(404, 'MEMBER_NOT_FOUND', 'Member not found.');
      }

      await deps.auth.revokeUserSessions(member.authUserId);
      const recovery = await deps.auth.generateRecoveryLink(member.email);

      await deps.db.recordActivity({
        memberId: admin.id,
        actionType: 'MEMBER_ACCESS_RESET',
        metadata: { targetMemberId: id, targetEmail: member.email },
      });

      return { reset: true, recoveryGenerated: Boolean(recovery.actionLink) };
    },
  );

  app.get('/api/admin/members/:id/activity', { preHandler: deps.requireAdmin }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const query = z
      .object({
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(30),
      })
      .parse(request.query);

    const res = await deps.db.listActivity({
      page: query.page,
      pageSize: query.pageSize,
      memberId: id,
    });

    return {
      items: res.items,
      page: query.page,
      pageSize: query.pageSize,
      totalCount: res.totalCount,
      totalPages: Math.max(1, Math.ceil(res.totalCount / query.pageSize)),
    };
  });

  app.patch('/api/admin/storage-settings', { preHandler: deps.requireAdmin }, async (request) => {
    const body = updateStorageSettingsSchema.parse(request.body);
    const admin = request.authUser!.profile;

    const normalizedPatch: Partial<{
      maxStorageBytes: number;
      warningThreshold: number;
      maxFileSizeBytes: number;
      maxDailyUploadBytes: number;
      maxConcurrentUploads: number;
      allowedExtensions: string[];
    }> = {};
    if (body.maxStorageBytes !== undefined) normalizedPatch.maxStorageBytes = body.maxStorageBytes;
    if (body.warningThreshold !== undefined) normalizedPatch.warningThreshold = body.warningThreshold;
    if (body.maxFileSizeBytes !== undefined) normalizedPatch.maxFileSizeBytes = body.maxFileSizeBytes;
    if (body.maxDailyUploadBytes !== undefined) {
      normalizedPatch.maxDailyUploadBytes = body.maxDailyUploadBytes;
    }
    if (body.maxConcurrentUploads !== undefined) {
      normalizedPatch.maxConcurrentUploads = body.maxConcurrentUploads;
    }
    if (body.allowedExtensions !== undefined) {
      normalizedPatch.allowedExtensions = Array.from(
        new Set(body.allowedExtensions.map((ext) => ext.trim().toLowerCase().replace(/^\./, ''))),
      );
    }

    const settings = await deps.db.updateStorageSettings(normalizedPatch);
    await deps.db.recordActivity({
      memberId: admin.id,
      actionType: 'STORAGE_SETTINGS_UPDATED',
      metadata: normalizedPatch,
    });

    return { settings };
  });

  app.post('/api/admin/cleanup-sessions', { preHandler: deps.requireAdmin }, async () => {
    const expired = await deps.db.cleanupExpiredUploadSessions();
    for (const session of expired) {
      await deps.storage.deleteObject(session.objectKey).catch(() => undefined);
    }
    return { cleanedCount: expired.length };
  });
}
