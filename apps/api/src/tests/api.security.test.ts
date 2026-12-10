import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { buildApp } from '../app.js';
import { loadConfig } from '../config/env.js';
import type {
  ActivityLogRecord,
  AuthAdminPort,
  DatabasePort,
  FileQueryOptions,
  FileRecord,
  InvitationRecord,
  ProfileRecord,
  StoragePort,
  StorageSettingsRecord,
  UploadSessionRecord,
} from '../services/ports.js';

function createInMemoryAdapters() {
  const usersByToken = new Map<string, { authUserId: string; email: string }>();
  const profiles = new Map<string, ProfileRecord>();
  const files = new Map<string, FileRecord>();
  const sessions = new Map<string, UploadSessionRecord>();
  const invitations = new Map<string, InvitationRecord>();
  const logs: ActivityLogRecord[] = [];
  const gcsObjects = new Map<string, { sizeBytes: number; contentType: string }>();

  let settings: StorageSettingsRecord = {
    maxStorageBytes: 10_000, // Small quota for deterministic quota-exhaustion tests
    warningThreshold: 70,
    maxFileSizeBytes: 8_000,
    maxDailyUploadBytes: 50_000,
    maxConcurrentUploads: 3,
    allowedExtensions: ['jpg', 'jpeg', 'png', 'mp4', 'pdf', 'zip'],
    updatedAt: new Date().toISOString(),
  };

  const auth: AuthAdminPort = {
    async verifyAccessToken(token) {
      return usersByToken.get(token) ?? null;
    },
    async createUser(input) {
      const authUserId = crypto.randomUUID();
      usersByToken.set(`token:${input.email.toLowerCase()}`, {
        authUserId,
        email: input.email.toLowerCase(),
      });
      return { authUserId };
    },
    async inviteUserByEmail(input) {
      const authUserId = crypto.randomUUID();
      usersByToken.set(`token:${input.email.toLowerCase()}`, {
        authUserId,
        email: input.email.toLowerCase(),
      });
      return { authUserId };
    },
    async generateRecoveryLink() {
      return { actionLink: 'https://example.supabase.co/recovery' };
    },
    async revokeUserSessions(authUserId) {
      for (const [token, val] of usersByToken.entries()) {
        if (val.authUserId === authUserId) {
          // Keep token map for auth check so API specifically tests DB INACTIVE enforcement
        }
      }
    },
  };

  const storage: StoragePort = {
    async createResumableUploadUrl({ objectKey }) {
      return `https://storage.googleapis.com/upload/storage/v1/b/test-bucket/o?uploadType=resumable&name=${encodeURIComponent(objectKey)}`;
    },
    async getObjectMetadata(objectKey) {
      const obj = gcsObjects.get(objectKey);
      return obj
        ? { exists: true, sizeBytes: obj.sizeBytes, contentType: obj.contentType }
        : { exists: false, sizeBytes: 0, contentType: null };
    },
    async generateSignedReadUrl({ objectKey, fileName, disposition }) {
      return `https://storage.googleapis.com/test-bucket/${objectKey}?disposition=${disposition}&name=${encodeURIComponent(fileName)}&X-Goog-Signature=test`;
    },
    async deleteObject(objectKey) {
      gcsObjects.delete(objectKey);
    },
    async checkHealth() {
      return 'healthy';
    },
  };

  const db: DatabasePort = {
    async checkHealth() {
      return 'healthy';
    },
    async countAdmins() {
      return Array.from(profiles.values()).filter((p) => p.role === 'ADMIN').length;
    },
    async getProfileByAuthUserId(authUserId) {
      return Array.from(profiles.values()).find((p) => p.authUserId === authUserId) ?? null;
    },
    async getProfileById(id) {
      return profiles.get(id) ?? null;
    },
    async getProfileByEmail(email) {
      return Array.from(profiles.values()).find((p) => p.email === email.toLowerCase()) ?? null;
    },
    async createProfile(input) {
      const now = new Date().toISOString();
      const record: ProfileRecord = {
        id: crypto.randomUUID(),
        authUserId: input.authUserId,
        fullName: input.fullName,
        email: input.email.toLowerCase(),
        role: input.role,
        status: input.status,
        createdAt: now,
        updatedAt: now,
      };
      profiles.set(record.id, record);
      return record;
    },
    async updateProfile(id, patch) {
      const existing = profiles.get(id);
      if (!existing) throw new Error('Not found');
      const updated = { ...existing, ...patch, updatedAt: new Date().toISOString() };
      profiles.set(id, updated);
      return updated;
    },
    async listProfiles({ page, pageSize, activeOnly }) {
      let list = Array.from(profiles.values());
      if (activeOnly) list = list.filter((p) => p.status === 'ACTIVE');
      const start = (page - 1) * pageSize;
      return { items: list.slice(start, start + pageSize), totalCount: list.length };
    },
    async getMemberStats() {
      const list = Array.from(profiles.values());
      const active = list.filter((p) => p.status === 'ACTIVE').length;
      return { total: list.length, active, inactive: list.length - active };
    },
    async createInvitation(input) {
      const rec: InvitationRecord = {
        id: crypto.randomUUID(),
        email: input.email,
        fullName: input.fullName,
        role: input.role,
        invitationStatus: 'PENDING',
        invitedBy: input.invitedBy,
        expiresAt: input.expiresAt,
        createdAt: new Date().toISOString(),
      };
      invitations.set(rec.id, rec);
      return rec;
    },
    async listInvitations(page, pageSize) {
      const list = Array.from(invitations.values());
      const start = (page - 1) * pageSize;
      return { items: list.slice(start, start + pageSize), totalCount: list.length };
    },
    async getStorageUsage() {
      const usedBytes = Array.from(files.values())
        .filter((f) => !f.deletedAt && f.uploadStatus === 'COMPLETED')
        .reduce((sum, f) => sum + f.fileSizeBytes, 0);
      const pendingBytes = Array.from(sessions.values())
        .filter((s) => s.uploadStatus === 'INITIATED' || s.uploadStatus === 'UPLOADING')
        .reduce((sum, s) => sum + s.fileSizeBytes, 0);
      return { usedBytes, pendingBytes, settings };
    },
    async updateStorageSettings(patch) {
      settings = { ...settings, ...patch, updatedAt: new Date().toISOString() };
      return settings;
    },
    async reserveUploadSession(input) {
      if (input.idempotencyKey) {
        const dup = Array.from(sessions.values()).find(
          (s) => s.memberId === input.memberId && s.idempotencyKey === input.idempotencyKey,
        );
        if (dup) return { allowed: false, reason: 'DUPLICATE_REQUEST', sessionId: dup.id };
      }
      if (input.fileSizeBytes > settings.maxFileSizeBytes) {
        return { allowed: false, reason: 'FILE_TOO_LARGE', sessionId: null };
      }
      const active = Array.from(sessions.values()).filter(
        (s) =>
          s.memberId === input.memberId &&
          (s.uploadStatus === 'INITIATED' || s.uploadStatus === 'UPLOADING'),
      );
      if (active.length >= settings.maxConcurrentUploads) {
        return { allowed: false, reason: 'CONCURRENT_LIMIT_REACHED', sessionId: null };
      }
      const { usedBytes, pendingBytes } = await db.getStorageUsage();
      if (usedBytes + pendingBytes + input.fileSizeBytes > settings.maxStorageBytes) {
        return { allowed: false, reason: 'STORAGE_QUOTA_REACHED', sessionId: null };
      }
      const now = new Date().toISOString();
      sessions.set(input.sessionId, {
        id: input.sessionId,
        memberId: input.memberId,
        fileName: input.fileName,
        objectKey: input.objectKey,
        uploadStatus: 'INITIATED',
        fileSizeBytes: input.fileSizeBytes,
        idempotencyKey: input.idempotencyKey,
        expiresAt: input.expiresAt,
        createdAt: now,
        updatedAt: now,
      });
      return { allowed: true, reason: 'OK', sessionId: input.sessionId };
    },
    async getUploadSessionById(id) {
      return sessions.get(id) ?? null;
    },
    async updateUploadSessionStatus(id, status) {
      const existing = sessions.get(id);
      if (!existing) throw new Error('Not found');
      const updated = { ...existing, uploadStatus: status, updatedAt: new Date().toISOString() };
      sessions.set(id, updated);
      return updated;
    },
    async cleanupExpiredUploadSessions() {
      return [];
    },
    async createFile(input) {
      const uploader = profiles.get(input.uploadedBy);
      const now = new Date().toISOString();
      const rec: FileRecord = {
        id: input.id,
        originalFileName: input.originalFileName,
        objectKey: input.objectKey,
        mimeType: input.mimeType,
        fileExtension: input.fileExtension,
        fileSizeBytes: input.fileSizeBytes,
        uploadedBy: input.uploadedBy,
        uploaderName: uploader?.fullName ?? 'Member',
        uploadStatus: 'COMPLETED',
        checksum: input.checksum ?? null,
        description: input.description ?? null,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };
      files.set(rec.id, rec);
      return rec;
    },
    async getFileById(id) {
      const f = files.get(id);
      return f && !f.deletedAt ? f : null;
    },
    async listFiles(options: FileQueryOptions) {
      let list = Array.from(files.values()).filter((f) => !f.deletedAt);
      if (options.extensions) {
        list = list.filter((f) => options.extensions!.includes(f.fileExtension));
      }
      if (options.uploadedBy) {
        list = list.filter((f) => f.uploadedBy === options.uploadedBy);
      }
      if (options.search) {
        const q = options.search.toLowerCase();
        list = list.filter((f) => f.originalFileName.toLowerCase().includes(q));
      }
      const start = (options.page - 1) * options.pageSize;
      return { items: list.slice(start, start + options.pageSize), totalCount: list.length };
    },
    async softDeleteFile(id) {
      const f = files.get(id);
      if (f) {
        files.set(id, { ...f, deletedAt: new Date().toISOString(), uploadStatus: 'DELETED' });
      }
    },
    async getFileStats() {
      const active = Array.from(files.values()).filter((f) => !f.deletedAt);
      return {
        totalFiles: active.length,
        uploadedToday: active.length,
        totalUploadBytes: active.reduce((s, f) => s + f.fileSizeBytes, 0),
      };
    },
    async recordActivity(input) {
      const member = profiles.get(input.memberId);
      const file = input.fileId ? files.get(input.fileId) : null;
      logs.unshift({
        id: crypto.randomUUID(),
        memberId: input.memberId,
        memberName: member?.fullName ?? 'Member',
        fileId: input.fileId ?? null,
        fileName: file?.originalFileName ?? null,
        actionType: input.actionType,
        metadata: input.metadata ?? {},
        createdAt: new Date().toISOString(),
      });
    },
    async listActivity({ page, pageSize, memberId, actionType }) {
      let list = logs;
      if (memberId) list = list.filter((l) => l.memberId === memberId);
      if (actionType) list = list.filter((l) => l.actionType === actionType);
      const start = (page - 1) * pageSize;
      return { items: list.slice(start, start + pageSize), totalCount: list.length };
    },
    async getDownloadStats() {
      const dl = logs.filter((l) => l.actionType === 'FILE_DOWNLOADED');
      return {
        totalDownloadsCount: dl.length,
        totalDownloadBytes: dl.reduce((s, l) => s + Number(l.metadata.fileSizeBytes ?? 0), 0),
      };
    },
  };

  return { auth, db, storage, gcsObjects };
}

test('TeamVault end-to-end API security, RBAC, sharing, and quota enforcement', async () => {
  const { auth, db, storage, gcsObjects } = createInMemoryAdapters();
  const config = loadConfig({
    NODE_ENV: 'test',
    FRONTEND_ORIGIN: 'http://localhost:5173',
    BOOTSTRAP_ADMIN_SECRET: 'super-secret-bootstrap-token-123',
  });

  const app = await buildApp({ config, auth, db, storage });

  // 1. Unauthenticated access blocked
  const unauthRes = await app.inject({ method: 'GET', url: '/api/files' });
  assert.equal(unauthRes.statusCode, 401);

  // 2. Bootstrap Admin once; lock permanently after
  const boot1 = await app.inject({
    method: 'POST',
    url: '/api/bootstrap/admin',
    payload: {
      secret: 'super-secret-bootstrap-token-123',
      email: 'admin@teamvault.test',
      fullName: 'Root Admin',
      password: 'StrongAdminPassword!123',
    },
  });
  assert.equal(boot1.statusCode, 201);

  const boot2 = await app.inject({
    method: 'POST',
    url: '/api/bootstrap/admin',
    payload: {
      secret: 'super-secret-bootstrap-token-123',
      email: 'attacker@teamvault.test',
      fullName: 'Attacker',
      password: 'StrongAdminPassword!123',
    },
  });
  assert.equal(boot2.statusCode, 409);

  const adminToken = 'token:admin@teamvault.test';

  // 3. Admin creates Member 1 & Member 2
  const m1Res = await app.inject({
    method: 'POST',
    url: '/api/admin/members',
    headers: { authorization: `Bearer ${adminToken}` },
    payload: { fullName: 'Member One', email: 'm1@teamvault.test', password: 'Password123!' },
  });
  assert.equal(m1Res.statusCode, 201);
  const m1Id = m1Res.json().member.id;

  const m2Res = await app.inject({
    method: 'POST',
    url: '/api/admin/members',
    headers: { authorization: `Bearer ${adminToken}` },
    payload: { fullName: 'Member Two', email: 'm2@teamvault.test', password: 'Password123!' },
  });
  assert.equal(m2Res.statusCode, 201);

  const m1Token = 'token:m1@teamvault.test';
  const m2Token = 'token:m2@teamvault.test';

  // 4. Ordinary member cannot access Admin endpoints
  const forbiddenAdmin = await app.inject({
    method: 'GET',
    url: '/api/admin/members',
    headers: { authorization: `Bearer ${m1Token}` },
  });
  assert.equal(forbiddenAdmin.statusCode, 403);

  // 5. Unsupported format rejected (415)
  const badExt = await app.inject({
    method: 'POST',
    url: '/api/uploads/initiate',
    headers: { authorization: `Bearer ${m1Token}` },
    payload: { fileName: 'malware.exe', mimeType: 'application/x-msdownload', fileSizeBytes: 500 },
  });
  assert.equal(badExt.statusCode, 415);

  // 6. Member 1 initiates upload (7,500 bytes -> triggers 70% warning out of 10,000 quota)
  const init1 = await app.inject({
    method: 'POST',
    url: '/api/uploads/initiate',
    headers: { authorization: `Bearer ${m1Token}` },
    payload: {
      fileName: 'Nature_View.jpg',
      mimeType: 'image/jpeg',
      fileSizeBytes: 7_500,
      idempotencyKey: 'idem-key-upload-001',
    },
  });
  assert.equal(init1.statusCode, 201);
  const { uploadSessionId, objectKey } = init1.json();
  assert.match(objectKey, /^teamvault\/shared\/\d{4}\/\d{2}\//);

  // Duplicate idempotency key rejected
  const dupInit = await app.inject({
    method: 'POST',
    url: '/api/uploads/initiate',
    headers: { authorization: `Bearer ${m1Token}` },
    payload: {
      fileName: 'Nature_View.jpg',
      mimeType: 'image/jpeg',
      fileSizeBytes: 7_500,
      idempotencyKey: 'idem-key-upload-001',
    },
  });
  assert.equal(dupInit.statusCode, 409);

  // Simulate direct browser->GCS upload completion
  gcsObjects.set(objectKey, { sizeBytes: 7_500, contentType: 'image/jpeg' });
  const complete1 = await app.inject({
    method: 'POST',
    url: `/api/uploads/${uploadSessionId}/complete`,
    headers: { authorization: `Bearer ${m1Token}` },
    payload: { mimeType: 'image/jpeg' },
  });
  assert.equal(complete1.statusCode, 201);
  const fileId = complete1.json().file.id;

  // 7. Member 2 sees Member 1's shared file & requests signed download URL
  const listForM2 = await app.inject({
    method: 'GET',
    url: '/api/files?category=photo',
    headers: { authorization: `Bearer ${m2Token}` },
  });
  assert.equal(listForM2.statusCode, 200);
  assert.equal(listForM2.json().items.length, 1);
  assert.equal(listForM2.json().items[0].originalFileName, 'Nature_View.jpg');

  const dlForM2 = await app.inject({
    method: 'POST',
    url: `/api/files/${fileId}/download-url`,
    headers: { authorization: `Bearer ${m2Token}` },
    payload: { disposition: 'attachment' },
  });
  assert.equal(dlForM2.statusCode, 200);
  assert.match(dlForM2.json().url, /X-Goog-Signature=/);

  // 8. Member 2 CANNOT delete Member 1's file
  const m2DeleteAttempt = await app.inject({
    method: 'DELETE',
    url: `/api/files/${fileId}`,
    headers: { authorization: `Bearer ${m2Token}` },
  });
  assert.equal(m2DeleteAttempt.statusCode, 403);

  // 9. Storage quota blocks upload that would exceed 10,000 bytes (7,500 used + 3,000 > 10,000)
  const overQuota = await app.inject({
    method: 'POST',
    url: '/api/uploads/initiate',
    headers: { authorization: `Bearer ${m2Token}` },
    payload: {
      fileName: 'Too_Much.mp4',
      mimeType: 'video/mp4',
      fileSizeBytes: 3_000,
    },
  });
  assert.equal(overQuota.statusCode, 507);

  // 10. Upload cancellation cleans up partial object
  const initCancel = await app.inject({
    method: 'POST',
    url: '/api/uploads/initiate',
    headers: { authorization: `Bearer ${m2Token}` },
    payload: {
      fileName: 'Small_Cancel.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: 1_000,
    },
  });
  assert.equal(initCancel.statusCode, 201);
  gcsObjects.set(initCancel.json().objectKey, { sizeBytes: 500, contentType: 'application/pdf' });
  const cancelRes = await app.inject({
    method: 'POST',
    url: `/api/uploads/${initCancel.json().uploadSessionId}/cancel`,
    headers: { authorization: `Bearer ${m2Token}` },
  });
  assert.equal(cancelRes.statusCode, 200);
  assert.equal(gcsObjects.has(initCancel.json().objectKey), false);

  // 11. Deactivated user cannot access shared files
  const deactivateRes = await app.inject({
    method: 'PATCH',
    url: `/api/admin/members/${m1Id}/status`,
    headers: { authorization: `Bearer ${adminToken}` },
    payload: { status: 'INACTIVE' },
  });
  assert.equal(deactivateRes.statusCode, 200);

  const lockedOut = await app.inject({
    method: 'GET',
    url: '/api/files',
    headers: { authorization: `Bearer ${m1Token}` },
  });
  assert.equal(lockedOut.statusCode, 403);
  assert.equal(lockedOut.json().code, 'ACCOUNT_INACTIVE');

  // 12. Admin CAN delete any file and removes physical GCS object
  const adminDelete = await app.inject({
    method: 'DELETE',
    url: `/api/files/${fileId}`,
    headers: { authorization: `Bearer ${adminToken}` },
  });
  assert.equal(adminDelete.statusCode, 200);
  assert.equal(gcsObjects.has(objectKey), false);

  await app.close();
});
