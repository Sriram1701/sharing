import crypto from 'node:crypto';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import { computeWarningLevel, HttpError } from '../lib/errors.js';
import type { DatabasePort, StoragePort } from '../services/ports.js';

const initiateSchema = z.object({
  fileName: z.string().min(1).max(255),
  mimeType: z.string().min(1).max(200),
  fileSizeBytes: z.number().int().positive(),
  scope: z.enum(['SHARED', 'PATIENT']).default('SHARED'),
  idempotencyKey: z.string().min(8).max(128).optional(),
  checksum: z.string().max(128).optional(),
  description: z.string().max(500).optional(),
});

const PATIENT_MEDIA_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'mp4', 'mov', 'avi', 'mkv', 'webm']);

const completeSchema = z.object({
  mimeType: z.string().min(1).max(200).optional(),
  checksum: z.string().max(128).optional(),
  description: z.string().max(500).optional(),
});

function extractExtension(fileName: string): string {
  const trimmed = fileName.trim();
  const lastDot = trimmed.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === trimmed.length - 1) return '';
  return trimmed.slice(lastDot + 1).toLowerCase();
}

function buildObjectKey(fileId: string, now = new Date()): string {
  const year = String(now.getUTCFullYear());
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `teamvault/shared/${year}/${month}/${fileId}`;
}

export function registerUploadRoutes(
  app: FastifyInstance,
  deps: {
    requireAuth: preHandlerHookHandler;
    db: DatabasePort;
    storage: StoragePort;
    storageProvider?: 'gcs' | 'supabase' | 'gdrive';
  },
) {
  app.post('/api/uploads/initiate', { preHandler: deps.requireAuth }, async (request, reply) => {
    const body = initiateSchema.parse(request.body);
    const member = request.authUser!.profile;
    const ext = extractExtension(body.fileName);

    if (body.scope === 'PATIENT') {
      if (member.role !== 'ADMIN' && member.role !== 'DOCTOR') {
        throw new HttpError(
          403,
          'CLINICAL_ACCESS_REQUIRED',
          'Only authorized doctors or administrators can upload patient medical media.',
        );
      }
      if (!ext || !PATIENT_MEDIA_EXTENSIONS.has(ext)) {
        throw new HttpError(
          415,
          'UNSUPPORTED_PATIENT_MEDIA',
          'Patient records support JPG, JPEG, PNG, WEBP, MP4, MOV, AVI, MKV, or WEBM media.',
        );
      }
    }

    const usage = await deps.db.getStorageUsage();
    const allowedSet = new Set(usage.settings.allowedExtensions.map((e) => e.toLowerCase()));
    if (body.scope === 'PATIENT') {
      allowedSet.add('webm');
    }
    if (!ext || !allowedSet.has(ext)) {
      throw new HttpError(
        415,
        'UNSUPPORTED_FORMAT',
        `File format ".${ext || 'unknown'}" is not permitted by administrator policy.`,
      );
    }

    if (body.fileSizeBytes > usage.settings.maxFileSizeBytes) {
      throw new HttpError(
        413,
        'FILE_TOO_LARGE',
        `File exceeds maximum allowed size of ${usage.settings.maxFileSizeBytes} bytes.`,
      );
    }

    const sessionId = crypto.randomUUID();
    const objectKey = buildObjectKey(sessionId);
    const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();

    const reservation = await deps.db.reserveUploadSession({
      sessionId,
      memberId: member.id,
      fileName: body.fileName.trim(),
      objectKey,
      fileSizeBytes: body.fileSizeBytes,
      idempotencyKey: body.idempotencyKey ?? null,
      expiresAt,
      scope: body.scope,
    });

    if (!reservation.allowed) {
      if (reservation.reason === 'DUPLICATE_REQUEST' && reservation.sessionId) {
        const existingSession = await deps.db.getUploadSessionById(reservation.sessionId);
        if (existingSession) {
          throw new HttpError(409, 'DUPLICATE_UPLOAD_REQUEST', 'Upload request already initiated.');
        }
      }
      if (reservation.reason === 'STORAGE_QUOTA_REACHED') {
        throw new HttpError(
          507,
          'STORAGE_QUOTA_REACHED',
          'TeamVault storage quota is full. No new uploads can be accepted.',
        );
      }
      if (reservation.reason === 'DAILY_QUOTA_REACHED') {
        throw new HttpError(429, 'DAILY_QUOTA_REACHED', 'Daily upload volume limit reached.');
      }
      if (reservation.reason === 'CONCURRENT_LIMIT_REACHED') {
        throw new HttpError(
          429,
          'CONCURRENT_LIMIT_REACHED',
          'Too many concurrent uploads in progress. Wait for one to finish.',
        );
      }
      throw new HttpError(400, reservation.reason, 'Upload could not be initiated.');
    }

    let resumableUploadUrl: string;
    try {
      const originHeader = typeof request.headers.origin === 'string' ? request.headers.origin : undefined;
      resumableUploadUrl = await deps.storage.createResumableUploadUrl({
        objectKey,
        contentType: body.mimeType,
        ...(originHeader ? { origin: originHeader } : {}),
      });
    } catch (err) {
      await deps.db.updateUploadSessionStatus(sessionId, 'FAILED').catch(() => undefined);
      throw err;
    }

    await deps.db.recordActivity({
      memberId: member.id,
      actionType: 'UPLOAD_INITIATED',
      metadata: { sessionId, fileName: body.fileName, fileSizeBytes: body.fileSizeBytes },
    });

    return reply.code(201).send({
      uploadSessionId: sessionId,
      fileId: sessionId,
      objectKey,
      resumableUploadUrl,
      uploadStrategy:
        deps.storageProvider === 'supabase'
          ? 'supabase-signed-put'
          : deps.storageProvider === 'gdrive'
            ? 'gdrive-resumable'
            : 'gcs-resumable',
      expiresAt,
    });
  });

  app.post('/api/uploads/:id/complete', { preHandler: deps.requireAuth }, async (request, reply) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const body = completeSchema.parse(request.body ?? {});
    const member = request.authUser!.profile;

    const session = await deps.db.getUploadSessionById(id);
    if (!session) {
      throw new HttpError(404, 'SESSION_NOT_FOUND', 'Upload session not found.');
    }
    if (session.memberId !== member.id && member.role !== 'ADMIN') {
      throw new HttpError(403, 'FORBIDDEN', 'You cannot complete another member’s upload.');
    }
    if (session.uploadStatus === 'COMPLETED') {
      const existingFile = await deps.db.getFileById(session.id);
      if (existingFile) {
        return reply.send({ file: existingFile });
      }
    }
    if (session.uploadStatus === 'CANCELLED') {
      throw new HttpError(409, 'UPLOAD_CANCELLED', 'This upload session was cancelled.');
    }

    const gcsMeta = await deps.storage.getObjectMetadata(session.objectKey);
    if (!gcsMeta.exists || gcsMeta.sizeBytes <= 0) {
      await deps.db.updateUploadSessionStatus(session.id, 'FAILED');
      throw new HttpError(
        400,
        'OBJECT_NOT_UPLOADED',
        'Uploaded file was not found in Google Cloud Storage.',
      );
    }

    const usage = await deps.db.getStorageUsage();
    if (gcsMeta.sizeBytes > usage.settings.maxFileSizeBytes) {
      await deps.storage.deleteObject(session.objectKey).catch(() => undefined);
      await deps.db.updateUploadSessionStatus(session.id, 'FAILED');
      throw new HttpError(413, 'FILE_TOO_LARGE', 'Uploaded object exceeded maximum file size.');
    }

    const ext = extractExtension(session.fileName);
    const createdFile = await deps.db.createFile({
      id: session.id,
      originalFileName: session.fileName,
      objectKey: session.objectKey,
      mimeType: body.mimeType ?? gcsMeta.contentType ?? 'application/octet-stream',
      fileExtension: ext,
      fileSizeBytes: gcsMeta.sizeBytes,
      uploadedBy: session.memberId,
      scope: session.scope,
      checksum: body.checksum ?? null,
      description: body.description ?? null,
    });

    await deps.db.updateUploadSessionStatus(session.id, 'COMPLETED');
    await deps.db.recordActivity({
      memberId: member.id,
      fileId: createdFile.id,
      actionType: 'UPLOAD_COMPLETED',
      metadata: {
        fileName: createdFile.originalFileName,
        fileSizeBytes: createdFile.fileSizeBytes,
      },
    });

    const newPercent = ((usage.usedBytes + gcsMeta.sizeBytes) / usage.settings.maxStorageBytes) * 100;
    const warning = computeWarningLevel(newPercent);
    if (warning >= 70) {
      await deps.db.recordActivity({
        memberId: member.id,
        fileId: createdFile.id,
        actionType: 'QUOTA_WARNING_TRIGGERED',
        metadata: { warningLevel: warning, usagePercent: Number(newPercent.toFixed(2)) },
      });
    }

    return reply.code(201).send({ file: createdFile });
  });

  app.post('/api/uploads/:id/cancel', { preHandler: deps.requireAuth }, async (request) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(request.params);
    const member = request.authUser!.profile;

    const session = await deps.db.getUploadSessionById(id);
    if (!session) {
      throw new HttpError(404, 'SESSION_NOT_FOUND', 'Upload session not found.');
    }
    if (session.memberId !== member.id && member.role !== 'ADMIN') {
      throw new HttpError(403, 'FORBIDDEN', 'You cannot cancel another member’s upload.');
    }

    await deps.storage.deleteObject(session.objectKey).catch(() => undefined);
    await deps.db.updateUploadSessionStatus(session.id, 'CANCELLED');
    await deps.db.recordActivity({
      memberId: member.id,
      actionType: 'UPLOAD_CANCELLED',
      metadata: { sessionId: session.id, fileName: session.fileName },
    });

    return { cancelled: true };
  });
}
