import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../lib/errors.js';
import type { DatabasePort, StoragePort } from '../services/ports.js';

const CATEGORY_EXTENSIONS: Record<string, string[]> = {
  photo: ['jpg', 'jpeg', 'png', 'webp', 'gif'],
  video: ['mp4', 'mov', 'avi', 'mkv'],
  document: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv'],
  archive: ['zip', 'rar'],
};

function resolveCategory(ext: string): 'photo' | 'video' | 'document' | 'archive' | 'other' {
  const lower = ext.toLowerCase();
  for (const [category, list] of Object.entries(CATEGORY_EXTENSIONS)) {
    if (list.includes(lower)) return category as 'photo' | 'video' | 'document' | 'archive';
  }
  return 'other';
}

export function registerFileRoutes(
  app: FastifyInstance,
  deps: { requireAuth: preHandlerHookHandler; db: DatabasePort; storage: StoragePort },
) {
  app.get('/api/files', { preHandler: deps.requireAuth }, async (request) => {
    const member = request.authUser!.profile;
    const query = z
      .object({
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(24),
        sort: z.enum(['newest', 'oldest', 'name', 'size']).default('newest'),
        category: z.enum(['photo', 'video', 'document', 'archive']).optional(),
        mine: z.enum(['true', 'false']).optional(),
        recent: z.enum(['true', 'false']).optional(),
        downloaded: z.enum(['true', 'false']).optional(),
        search: z.string().max(120).optional(),
        dateFrom: z.string().optional(),
      })
      .parse(request.query);

    const extensions = query.category ? CATEGORY_EXTENSIONS[query.category] : undefined;
    const res = await deps.db.listFiles({
      page: query.page,
      pageSize: query.pageSize,
      sort: query.sort,
      scope: 'SHARED',
      ...(extensions ? { extensions } : {}),
      ...(query.mine === 'true' ? { uploadedBy: member.id } : {}),
      ...(query.recent === 'true' ? { recentOnly: true } : {}),
      ...(query.downloaded === 'true' ? { downloadedOnly: true } : {}),
      ...(query.search ? { search: query.search } : {}),
      ...(query.dateFrom ? { dateFrom: query.dateFrom } : {}),
    });

    return {
      items: res.items.map((item) => ({
        ...item,
        category: resolveCategory(item.fileExtension),
      })),
      page: query.page,
      pageSize: query.pageSize,
      totalCount: res.totalCount,
      totalPages: Math.max(1, Math.ceil(res.totalCount / query.pageSize)),
    };
  });

  app.get('/api/files/:id', { preHandler: deps.requireAuth }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const member = request.authUser!.profile;
    const file = await deps.db.getFileById(id);
    if (!file) {
      throw new HttpError(404, 'FILE_NOT_FOUND', 'File not found.');
    }
    if (file.scope === 'PATIENT' && member.role !== 'ADMIN' && member.role !== 'DOCTOR') {
      throw new HttpError(403, 'FORBIDDEN', 'Unauthorized access to patient media.');
    }
    return {
      file: {
        ...file,
        category: resolveCategory(file.fileExtension),
      },
    };
  });

  app.post('/api/files/:id/download-url', { preHandler: deps.requireAuth }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = z
      .object({
        disposition: z.enum(['attachment', 'inline']).default('attachment'),
      })
      .parse(request.body ?? {});

    const member = request.authUser!.profile;
    const file = await deps.db.getFileById(id);
    if (!file) {
      throw new HttpError(404, 'FILE_NOT_FOUND', 'File not found.');
    }
    if (file.scope === 'PATIENT' && member.role !== 'ADMIN' && member.role !== 'DOCTOR') {
      throw new HttpError(403, 'FORBIDDEN', 'Unauthorized access to patient media.');
    }

    const proto =
      (request.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim() ||
      request.protocol;
    const host =
      (request.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim() ||
      request.headers.host;
    const baseUrl = host ? `${proto}://${host}` : '';

    const url = await deps.storage.generateSignedReadUrl({
      objectKey: file.objectKey,
      fileName: file.originalFileName,
      disposition: body.disposition,
      expiresInSeconds: 600,
      ...(baseUrl ? { baseUrl } : {}),
    });

    await deps.db.recordActivity({
      memberId: member.id,
      fileId: file.id,
      actionType: body.disposition === 'inline' ? 'FILE_PREVIEWED' : 'FILE_DOWNLOADED',
      metadata: {
        fileName: file.originalFileName,
        fileSizeBytes: file.fileSizeBytes,
      },
    });

    return {
      url,
      expiresInSeconds: 600,
      fileName: file.originalFileName,
      mimeType: file.mimeType,
    };
  });

  app.delete('/api/files/:id', { preHandler: deps.requireAuth }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const member = request.authUser!.profile;

    const file = await deps.db.getFileById(id);
    if (!file) {
      throw new HttpError(404, 'FILE_NOT_FOUND', 'File not found.');
    }

    if (member.role !== 'ADMIN' && file.uploadedBy !== member.id) {
      throw new HttpError(403, 'FORBIDDEN', 'Members can only delete files they uploaded.');
    }

    await deps.storage.deleteObject(file.objectKey);
    await deps.db.softDeleteFile(file.id);
    await deps.db.recordActivity({
      memberId: member.id,
      fileId: file.id,
      actionType: 'FILE_DELETED',
      metadata: {
        fileName: file.originalFileName,
        deletedByRole: member.role,
      },
    });

    return { deleted: true, id: file.id };
  });
}
