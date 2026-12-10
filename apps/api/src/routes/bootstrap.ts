import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../config/env.js';
import { HttpError } from '../lib/errors.js';
import type { AuthAdminPort, DatabasePort } from '../services/ports.js';

const bootstrapSchema = z.object({
  secret: z.string().min(12),
  email: z.string().email(),
  fullName: z.string().min(2).max(120),
  password: z.string().min(10).max(128),
});

function timingSafeMatch(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export function registerBootstrapRoutes(
  app: FastifyInstance,
  deps: { config: AppConfig; auth: AuthAdminPort; db: DatabasePort },
) {
  app.post('/api/bootstrap/admin', async (request, reply) => {
    const configuredSecret = deps.config.BOOTSTRAP_ADMIN_SECRET.trim();
    if (!configuredSecret || configuredSecret.startsWith('CHANGE_ME')) {
      throw new HttpError(
        503,
        'BOOTSTRAP_DISABLED',
        'Bootstrap secret is not configured on the server.',
      );
    }

    const body = bootstrapSchema.parse(request.body);
    if (!timingSafeMatch(body.secret, configuredSecret)) {
      throw new HttpError(403, 'INVALID_BOOTSTRAP_SECRET', 'Invalid bootstrap secret.');
    }

    const adminCount = await deps.db.countAdmins();
    if (adminCount > 0) {
      throw new HttpError(
        409,
        'BOOTSTRAP_ALREADY_COMPLETED',
        'An administrator account already exists. Bootstrap is permanently locked.',
      );
    }

    const { authUserId } = await deps.auth.createUser({
      email: body.email,
      password: body.password,
      fullName: body.fullName,
      emailConfirm: true,
    });

    const profile = await deps.db.createProfile({
      authUserId,
      fullName: body.fullName,
      email: body.email,
      role: 'ADMIN',
      status: 'ACTIVE',
    });

    await deps.db.recordActivity({
      memberId: profile.id,
      actionType: 'MEMBER_CREATED',
      metadata: { role: 'ADMIN', bootstrap: true },
    });

    return reply.code(201).send({
      bootstrapped: true,
      admin: {
        id: profile.id,
        email: profile.email,
        fullName: profile.fullName,
        role: profile.role,
      },
    });
  });
}
