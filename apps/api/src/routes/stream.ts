import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { HttpError } from '../lib/errors.js';
import { GoogleDriveStorageAdapter } from '../services/googleDriveStorage.js';
import type { StoragePort } from '../services/ports.js';

export function registerStreamRoutes(app: FastifyInstance, deps: { storage: StoragePort }) {
  app.get('/api/storage/stream', async (request, reply) => {
    if (!(deps.storage instanceof GoogleDriveStorageAdapter)) {
      throw new HttpError(404, 'STREAM_NOT_SUPPORTED', 'Stream proxy is only used for Google Drive storage.');
    }

    const { token } = z.object({ token: z.string().min(10) }).parse(request.query);
    const rangeHeader =
      typeof request.headers.range === 'string' ? request.headers.range : undefined;

    await deps.storage.streamToReply(token, rangeHeader, reply);
  });
}
