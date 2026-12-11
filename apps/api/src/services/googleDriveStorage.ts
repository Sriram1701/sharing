import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import type { FastifyReply } from 'fastify';
import type { AppConfig } from '../config/env.js';
import { HttpError } from '../lib/errors.js';
import type { StoragePort } from './ports.js';

interface StreamPayload {
  k: string; // objectKey
  n: string; // fileName
  d: 'inline' | 'attachment';
  exp: number;
}

export class GoogleDriveStorageAdapter implements StoragePort {
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly refreshToken: string;
  private readonly folderId: string;
  private readonly signingSecret: string;
  private readonly apiPublicUrl: string;

  private cachedToken: { accessToken: string; expiresAtMs: number } | null = null;

  constructor(config: AppConfig) {
    this.clientId = config.GOOGLE_DRIVE_CLIENT_ID.trim();
    this.clientSecret = config.GOOGLE_DRIVE_CLIENT_SECRET.trim();
    this.refreshToken = config.GOOGLE_DRIVE_REFRESH_TOKEN.trim();
    this.folderId = config.GOOGLE_DRIVE_FOLDER_ID.trim();
    this.apiPublicUrl = config.API_PUBLIC_URL.trim().replace(/\/+$/, '');
    this.signingSecret =
      config.STREAM_SIGNING_SECRET.trim() ||
      config.SUPABASE_SERVICE_ROLE_KEY.trim() ||
      config.BOOTSTRAP_ADMIN_SECRET.trim() ||
      'teamvault-dev-stream-secret';
  }

  private isConfigured(): boolean {
    return Boolean(this.clientId && this.clientSecret && this.refreshToken && this.folderId);
  }

  private requireConfigured() {
    if (!this.isConfigured()) {
      throw new HttpError(
        503,
        'GDRIVE_UNCONFIGURED',
        'Google Drive storage credentials are not configured.',
      );
    }
  }

  private async getAccessToken(): Promise<string> {
    this.requireConfigured();
    if (this.cachedToken && Date.now() < this.cachedToken.expiresAtMs - 60_000) {
      return this.cachedToken.accessToken;
    }

    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        refresh_token: this.refreshToken,
        grant_type: 'refresh_token',
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new HttpError(
        502,
        'GDRIVE_AUTH_FAILED',
        `Unable to refresh Google Drive OAuth token (${res.status}): ${text.slice(0, 120)}`,
      );
    }

    const json = (await res.json()) as { access_token: string; expires_in: number };
    this.cachedToken = {
      accessToken: json.access_token,
      expiresAtMs: Date.now() + (json.expires_in || 3600) * 1000,
    };
    return json.access_token;
  }

  private async findDriveFileByKey(
    objectKey: string,
  ): Promise<{ id: string; sizeBytes: number; contentType: string | null } | null> {
    const token = await this.getAccessToken();
    const safeKey = objectKey.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    const q = `appProperties has { key='teamvaultKey' and value='${safeKey}' } and trashed = false`;

    const url = new URL('https://www.googleapis.com/drive/v3/files');
    url.searchParams.set('q', q);
    url.searchParams.set('fields', 'files(id,size,mimeType)');
    url.searchParams.set('pageSize', '1');

    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      throw new HttpError(502, 'GDRIVE_QUERY_FAILED', `Google Drive query failed (${res.status}).`);
    }

    const data = (await res.json()) as {
      files?: Array<{ id: string; size?: string; mimeType?: string }>;
    };
    const file = data.files?.[0];
    if (!file) return null;

    return {
      id: file.id,
      sizeBytes: Number(file.size ?? 0),
      contentType: file.mimeType ?? null,
    };
  }

  async createResumableUploadUrl(input: {
    objectKey: string;
    contentType: string;
    origin?: string;
  }): Promise<string> {
    const token = await this.getAccessToken();
    const fileName = input.objectKey.split('/').pop() || input.objectKey;

    const headers: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': input.contentType || 'application/octet-stream',
    };
    if (input.origin) {
      headers.Origin = input.origin;
    }

    const res = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable',
      {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: fileName,
          parents: [this.folderId],
          appProperties: {
            teamvaultKey: input.objectKey,
          },
        }),
      },
    );

    const sessionUri = res.headers.get('location');
    if (!res.ok || !sessionUri) {
      const errText = await res.text().catch(() => '');
      throw new HttpError(
        502,
        'GDRIVE_INITIATE_FAILED',
        `Google Drive upload initiation failed (${res.status}): ${errText.slice(0, 140)}`,
      );
    }
    return sessionUri;
  }

  async getObjectMetadata(
    objectKey: string,
  ): Promise<{ exists: boolean; sizeBytes: number; contentType: string | null }> {
    const found = await this.findDriveFileByKey(objectKey);
    if (!found) {
      return { exists: false, sizeBytes: 0, contentType: null };
    }
    return {
      exists: true,
      sizeBytes: found.sizeBytes,
      contentType: found.contentType,
    };
  }

  private signPayload(payload: StreamPayload): string {
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = crypto
      .createHmac('sha256', this.signingSecret)
      .update(encoded)
      .digest('base64url');
    return `${encoded}.${sig}`;
  }

  verifyStreamToken(token: string): StreamPayload {
    const parts = token.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      throw new HttpError(401, 'INVALID_STREAM_TOKEN', 'Invalid media stream token.');
    }
    const [encoded, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', this.signingSecret)
      .update(encoded)
      .digest('base64url');

    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new HttpError(401, 'INVALID_STREAM_TOKEN', 'Invalid media stream signature.');
    }

    let parsed: StreamPayload;
    try {
      parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as StreamPayload;
    } catch {
      throw new HttpError(401, 'INVALID_STREAM_TOKEN', 'Malformed stream token.');
    }

    if (!parsed.exp || Date.now() > parsed.exp) {
      throw new HttpError(401, 'STREAM_TOKEN_EXPIRED', 'Signed media link expired. Please retry.');
    }
    return parsed;
  }

  async generateSignedReadUrl(input: {
    objectKey: string;
    fileName: string;
    disposition: 'inline' | 'attachment';
    expiresInSeconds?: number;
    baseUrl?: string;
  }): Promise<string> {
    this.requireConfigured();
    const exp = Date.now() + (input.expiresInSeconds ?? 600) * 1000;
    const token = this.signPayload({
      k: input.objectKey,
      n: input.fileName,
      d: input.disposition,
      exp,
    });
    const base = this.apiPublicUrl || (input.baseUrl ?? '').replace(/\/+$/, '');
    return `${base}/api/storage/stream?token=${encodeURIComponent(token)}`;
  }

  async streamToReply(
    token: string,
    rangeHeader: string | undefined,
    reply: FastifyReply,
  ): Promise<void> {
    const payload = this.verifyStreamToken(token);
    const found = await this.findDriveFileByKey(payload.k);
    if (!found) {
      throw new HttpError(404, 'FILE_NOT_FOUND', 'File not found in Google Drive.');
    }

    const oauthToken = await this.getAccessToken();
    const headers: Record<string, string> = {
      Authorization: `Bearer ${oauthToken}`,
    };
    if (rangeHeader) {
      headers.Range = rangeHeader;
    }

    const driveRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(found.id)}?alt=media`,
      { headers },
    );

    if (!driveRes.ok || !driveRes.body) {
      throw new HttpError(
        driveRes.status === 416 ? 416 : 502,
        'GDRIVE_STREAM_ERROR',
        `Google Drive stream failed (${driveRes.status}).`,
      );
    }

    const safeName = payload.n.replace(/["\\\r\n]/g, '_');
    reply.code(driveRes.status);
    reply.header(
      'Content-Type',
      driveRes.headers.get('content-type') || found.contentType || 'application/octet-stream',
    );
    reply.header('Content-Disposition', `${payload.d}; filename="${safeName}"`);
    reply.header('Cache-Control', 'private, no-store');
    reply.header('Accept-Ranges', 'bytes');

    const contentLength = driveRes.headers.get('content-length');
    if (contentLength) reply.header('Content-Length', contentLength);
    const contentRange = driveRes.headers.get('content-range');
    if (contentRange) reply.header('Content-Range', contentRange);

    const nodeStream = Readable.fromWeb(
      driveRes.body as unknown as import('node:stream/web').ReadableStream<Uint8Array>,
    );
    await reply.send(nodeStream);
  }

  async deleteObject(objectKey: string): Promise<void> {
    const found = await this.findDriveFileByKey(objectKey).catch(() => null);
    if (!found) return;
    const token = await this.getAccessToken();
    await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(found.id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => undefined);
  }

  async checkHealth(): Promise<'healthy' | 'unconfigured' | 'error'> {
    if (!this.isConfigured()) return 'unconfigured';
    try {
      const token = await this.getAccessToken();
      const res = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(this.folderId)}?fields=id,trashed`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      if (!res.ok) return 'error';
      const meta = (await res.json()) as { id?: string; trashed?: boolean };
      return meta.id && !meta.trashed ? 'healthy' : 'error';
    } catch {
      return 'error';
    }
  }
}
