import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { getAllowedOrigins, loadConfig, type AppConfig } from './config/env.js';
import { HttpError } from './lib/errors.js';
import { createAuthHooks } from './middleware/auth.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerBootstrapRoutes } from './routes/bootstrap.js';
import { registerFileRoutes } from './routes/files.js';
import { registerPatientRoutes } from './routes/patients.js';
import { registerStreamRoutes } from './routes/stream.js';
import { registerUploadRoutes } from './routes/uploads.js';
import { registerWorkspaceRoutes } from './routes/workspace.js';
import { GcsStorageAdapter } from './services/gcs.js';
import { GoogleDriveStorageAdapter } from './services/googleDriveStorage.js';
import type { AuthAdminPort, DatabasePort, StoragePort } from './services/ports.js';
import {
  createSupabaseClientAdmin,
  SupabaseAuthAdapter,
  SupabaseDatabaseAdapter,
} from './services/supabase.js';
import { SupabaseStorageAdapter } from './services/supabaseStorage.js';

export interface AppDependencies {
  config?: AppConfig;
  auth?: AuthAdminPort;
  db?: DatabasePort;
  storage?: StoragePort;
}

export async function buildApp(customDeps: AppDependencies = {}): Promise<FastifyInstance> {
  const config = customDeps.config ?? loadConfig();
  const supaClient =
    customDeps.auth && customDeps.db ? null : createSupabaseClientAdmin(config);

  const auth = customDeps.auth ?? new SupabaseAuthAdapter(supaClient);
  const db = customDeps.db ?? new SupabaseDatabaseAdapter(supaClient);
  const storage =
    customDeps.storage ??
    (config.STORAGE_PROVIDER === 'supabase'
      ? new SupabaseStorageAdapter(supaClient, config.SUPABASE_STORAGE_BUCKET)
      : config.STORAGE_PROVIDER === 'gdrive'
        ? new GoogleDriveStorageAdapter(config)
        : new GcsStorageAdapter(config));

  const app = Fastify({
    logger: config.NODE_ENV !== 'test',
    trustProxy: true,
  });

  await app.register(helmet, {
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  });

  const allowedOrigins = getAllowedOrigins(config.FRONTEND_ORIGIN);
  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.includes(origin)) {
        cb(null, true);
        return;
      }
      cb(new HttpError(403, 'CORS_DENIED', 'Origin not allowed.'), false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  await app.register(rateLimit, {
    max: config.NODE_ENV === 'test' ? 1000 : 120,
    timeWindow: '1 minute',
  });

  app.setErrorHandler((err, request, reply) => {
    if (err instanceof HttpError) {
      return reply.code(err.statusCode).send({
        code: err.code,
        message: err.message,
      });
    }
    if (err instanceof ZodError) {
      return reply.code(400).send({
        code: 'VALIDATION_ERROR',
        message: 'Invalid request payload.',
        issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }

    const status = (err as { statusCode?: number }).statusCode ?? 500;
    request.log.error({ err }, 'Unhandled API error');
    return reply.code(status >= 400 && status < 600 ? status : 500).send({
      code: 'INTERNAL_ERROR',
      message: status === 429 ? 'Rate limit exceeded. Please retry shortly.' : 'Internal server error.',
    });
  });

  app.get('/health', async () => {
    const [database, gcs] = await Promise.all([db.checkHealth(), storage.checkHealth()]);
    return {
      status: 'ok',
      service: 'teamvault-api',
      dependencies: {
        database,
        storage: gcs,
      },
      timestamp: new Date().toISOString(),
    };
  });

  const { requireAuth, requireAdmin, requireClinicalStaff } = createAuthHooks(auth, db);

  registerBootstrapRoutes(app, { config, auth, db });
  registerWorkspaceRoutes(app, { requireAuth, db });
  registerUploadRoutes(app, {
    requireAuth,
    db,
    storage,
    storageProvider: config.STORAGE_PROVIDER,
  });
  registerFileRoutes(app, { requireAuth, db, storage });
  registerPatientRoutes(app, { requireClinicalStaff, db, storage });
  registerStreamRoutes(app, { storage });
  registerAdminRoutes(app, {
    requireAdmin,
    auth,
    db,
    storage,
    frontendOrigin: config.FRONTEND_ORIGIN,
  });

  return app;
}
