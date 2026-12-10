import { Storage } from '@google-cloud/storage';
import type { AppConfig } from '../config/env.js';
import { HttpError } from '../lib/errors.js';
import type { StoragePort } from './ports.js';

export class GcsStorageAdapter implements StoragePort {
  private readonly storage: Storage | null;
  private readonly bucketName: string;

  constructor(config: AppConfig) {
    this.bucketName = config.GCS_BUCKET_NAME.trim();
    if (!this.bucketName || !config.GCP_PROJECT_ID) {
      this.storage = null;
      return;
    }
    this.storage = new Storage({ projectId: config.GCP_PROJECT_ID });
  }

  private getBucket() {
    if (!this.storage || !this.bucketName) {
      throw new HttpError(
        503,
        'GCS_UNCONFIGURED',
        'Google Cloud Storage bucket is not configured.',
      );
    }
    return this.storage.bucket(this.bucketName);
  }

  async createResumableUploadUrl(input: {
    objectKey: string;
    contentType: string;
    origin?: string;
  }): Promise<string> {
    const bucket = this.getBucket();
    const file = bucket.file(input.objectKey);
    const [uri] = await file.createResumableUpload({
      ...(input.origin ? { origin: input.origin } : {}),
      metadata: {
        contentType: input.contentType,
      },
    });
    return uri;
  }

  async getObjectMetadata(
    objectKey: string,
  ): Promise<{ exists: boolean; sizeBytes: number; contentType: string | null }> {
    const bucket = this.getBucket();
    const file = bucket.file(objectKey);
    const [exists] = await file.exists();
    if (!exists) {
      return { exists: false, sizeBytes: 0, contentType: null };
    }
    const [meta] = await file.getMetadata();
    return {
      exists: true,
      sizeBytes: Number(meta.size ?? 0),
      contentType: meta.contentType ?? null,
    };
  }

  async generateSignedReadUrl(input: {
    objectKey: string;
    fileName: string;
    disposition: 'inline' | 'attachment';
    expiresInSeconds?: number;
  }): Promise<string> {
    const bucket = this.getBucket();
    const file = bucket.file(input.objectKey);
    const safeName = input.fileName.replace(/["\\\r\n]/g, '_');
    const expires = Date.now() + (input.expiresInSeconds ?? 600) * 1000;

    const [url] = await file.getSignedUrl({
      version: 'v4',
      action: 'read',
      expires,
      responseDisposition: `${input.disposition}; filename="${safeName}"`,
    });
    return url;
  }

  async deleteObject(objectKey: string): Promise<void> {
    const bucket = this.getBucket();
    const file = bucket.file(objectKey);
    await file.delete({ ignoreNotFound: true });
  }

  async checkHealth(): Promise<'healthy' | 'unconfigured' | 'error'> {
    if (!this.storage || !this.bucketName) return 'unconfigured';
    try {
      const [exists] = await this.storage.bucket(this.bucketName).exists();
      return exists ? 'healthy' : 'error';
    } catch {
      return 'error';
    }
  }
}
