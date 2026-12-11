import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import { formatStorageUsage } from '../lib/errors.js';
import type { DatabasePort } from '../services/ports.js';

function mapCategory(extension: string): 'photo' | 'video' | 'document' | 'archive' | 'other' {
  const ext = extension.toLowerCase();
  if (['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext)) return 'photo';
  if (['mp4', 'mov', 'avi', 'mkv'].includes(ext)) return 'video';
  if (['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv'].includes(ext)) {
    return 'document';
  }
  if (['zip', 'rar'].includes(ext)) return 'archive';
  return 'other';
}

export function registerWorkspaceRoutes(
  app: FastifyInstance,
  deps: { requireAuth: preHandlerHookHandler; db: DatabasePort },
) {
  app.get('/api/me', { preHandler: deps.requireAuth }, async (request) => {
    const profile = request.authUser!.profile;
    const usage = await deps.db.getStorageUsage();

    return {
      profile,
      storage: formatStorageUsage({
        usedBytes: usage.usedBytes,
        maxStorageBytes: usage.settings.maxStorageBytes,
        maxFileSizeBytes: usage.settings.maxFileSizeBytes,
        maxDailyUploadBytes: usage.settings.maxDailyUploadBytes,
        maxConcurrentUploads: usage.settings.maxConcurrentUploads,
        allowedExtensions: usage.settings.allowedExtensions,
      }),
    };
  });

  app.get('/api/storage/usage', { preHandler: deps.requireAuth }, async () => {
    const usage = await deps.db.getStorageUsage();
    return formatStorageUsage({
      usedBytes: usage.usedBytes,
      maxStorageBytes: usage.settings.maxStorageBytes,
      maxFileSizeBytes: usage.settings.maxFileSizeBytes,
      maxDailyUploadBytes: usage.settings.maxDailyUploadBytes,
      maxConcurrentUploads: usage.settings.maxConcurrentUploads,
      allowedExtensions: usage.settings.allowedExtensions,
    });
  });

  app.get('/api/dashboard', { preHandler: deps.requireAuth }, async () => {
    const [members, fileStats, usage, downloads, recentFilesRes, recentActivityRes] =
      await Promise.all([
        deps.db.getMemberStats(),
        deps.db.getFileStats(),
        deps.db.getStorageUsage(),
        deps.db.getDownloadStats(),
        deps.db.listFiles({ page: 1, pageSize: 6, sort: 'newest', scope: 'SHARED' }),
        deps.db.listActivity({ page: 1, pageSize: 8 }),
      ]);

    return {
      members,
      files: {
        total: fileStats.totalFiles,
        uploadedToday: fileStats.uploadedToday,
      },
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
      recentFiles: recentFilesRes.items.map((item) => ({
        ...item,
        category: mapCategory(item.fileExtension),
      })),
      recentActivity: recentActivityRes.items,
    };
  });

  app.get('/api/members', { preHandler: deps.requireAuth }, async (request) => {
    const query = z
      .object({
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(50),
      })
      .parse(request.query);

    const res = await deps.db.listProfiles({
      page: query.page,
      pageSize: query.pageSize,
      activeOnly: true,
    });

    return {
      items: res.items,
      page: query.page,
      pageSize: query.pageSize,
      totalCount: res.totalCount,
      totalPages: Math.max(1, Math.ceil(res.totalCount / query.pageSize)),
    };
  });

  app.get('/api/activity', { preHandler: deps.requireAuth }, async (request) => {
    const profile = request.authUser!.profile;
    const query = z
      .object({
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(30),
        actionType: z.string().optional(),
      })
      .parse(request.query);

    const res = await deps.db.listActivity({
      page: query.page,
      pageSize: query.pageSize,
      ...(profile.role !== 'ADMIN' ? { memberId: profile.id } : {}),
      ...(query.actionType ? { actionType: query.actionType } : {}),
    });

    return {
      items: res.items,
      page: query.page,
      pageSize: query.pageSize,
      totalCount: res.totalCount,
      totalPages: Math.max(1, Math.ceil(res.totalCount / query.pageSize)),
    };
  });
}
