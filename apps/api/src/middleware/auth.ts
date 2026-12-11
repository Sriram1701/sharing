import type { FastifyReply, FastifyRequest } from 'fastify';
import { HttpError } from '../lib/errors.js';
import type { AuthAdminPort, DatabasePort, ProfileRecord } from '../services/ports.js';

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: {
      authUserId: string;
      email: string;
      profile: ProfileRecord;
    };
  }
}

export function createAuthHooks(authPort: AuthAdminPort, db: DatabasePort) {
  async function requireAuth(request: FastifyRequest, _reply: FastifyReply) {
    const header = request.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      throw new HttpError(401, 'UNAUTHORIZED', 'Authentication token is required.');
    }
    const token = header.slice('Bearer '.length).trim();
    if (!token) {
      throw new HttpError(401, 'UNAUTHORIZED', 'Authentication token is empty.');
    }

    const verified = await authPort.verifyAccessToken(token);
    if (!verified) {
      throw new HttpError(401, 'INVALID_TOKEN', 'Session expired or invalid authentication token.');
    }

    const profile = await db.getProfileByAuthUserId(verified.authUserId);
    if (!profile) {
      throw new HttpError(403, 'PROFILE_NOT_FOUND', 'Account is not provisioned in TeamVault.');
    }

    if (profile.status !== 'ACTIVE') {
      throw new HttpError(
        403,
        'ACCOUNT_INACTIVE',
        'Your TeamVault account is deactivated. Contact an administrator.',
      );
    }

    request.authUser = {
      authUserId: verified.authUserId,
      email: verified.email,
      profile,
    };
  }

  async function requireAdmin(request: FastifyRequest, reply: FastifyReply) {
    await requireAuth(request, reply);
    if (request.authUser?.profile.role !== 'ADMIN') {
      throw new HttpError(403, 'FORBIDDEN', 'Administrator access is required.');
    }
  }

  async function requireClinicalStaff(request: FastifyRequest, reply: FastifyReply) {
    await requireAuth(request, reply);
    const role = request.authUser?.profile.role;
    if (role !== 'ADMIN' && role !== 'DOCTOR') {
      throw new HttpError(
        403,
        'CLINICAL_ACCESS_REQUIRED',
        'Only authorized doctors or administrators can access patient medical records.',
      );
    }
  }

  return { requireAuth, requireAdmin, requireClinicalStaff };
}
