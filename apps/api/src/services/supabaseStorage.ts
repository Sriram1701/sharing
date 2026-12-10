import type { SupabaseClient } from '@supabase/supabase-js';
import { HttpError } from '../lib/errors.js';
import type { StoragePort } from './ports.js';

export class SupabaseStorageAdapter implements StoragePort {
  constructor(
    private readonly client: SupabaseClient | null,
    private readonly bucketName: string,
  ) {}

  private requireClient(): SupabaseClient {
    if (!this.client) {
      throw new HttpError(
        503,
        'SUPABASE_STORAGE_UNCONFIGURED',
        'Supabase Storage client is not configured.',
      );
    }
    return this.client;
  }

  async ensurePrivateBucket(): Promise<void> {
    const client = this.requireClient();
    const { data, error } = await client.storage.getBucket(this.bucketName);
    if (!error && data) {
      if (data.public) {
        await client.storage.updateBucket(this.bucketName, { public: false });
      }
      return;
    }

    const { error: createErr } = await client.storage.createBucket(this.bucketName, {
      public: false,
    });
    if (createErr && !createErr.message.toLowerCase().includes('already exists')) {
      throw new HttpError(500, 'STORAGE_BUCKET_ERROR', createErr.message);
    }
  }

  async createResumableUploadUrl(input: {
    objectKey: string;
    contentType: string;
    origin?: string;
  }): Promise<string> {
    const client = this.requireClient();
    const { data, error } = await client.storage
      .from(this.bucketName)
      .createSignedUploadUrl(input.objectKey, { upsert: true });

    if (error || !data?.signedUrl) {
      throw new HttpError(
        500,
        'SIGNED_UPLOAD_URL_FAILED',
        error?.message ?? 'Failed to create signed upload URL.',
      );
    }
    return data.signedUrl;
  }

  async getObjectMetadata(
    objectKey: string,
  ): Promise<{ exists: boolean; sizeBytes: number; contentType: string | null }> {
    const client = this.requireClient();
    const { data, error } = await client.storage.from(this.bucketName).info(objectKey);

    if (error || !data) {
      return { exists: false, sizeBytes: 0, contentType: null };
    }

    return {
      exists: true,
      sizeBytes: Number(data.size ?? 0),
      contentType: data.contentType ?? null,
    };
  }

  async generateSignedReadUrl(input: {
    objectKey: string;
    fileName: string;
    disposition: 'inline' | 'attachment';
    expiresInSeconds?: number;
  }): Promise<string> {
    const client = this.requireClient();
    const { data, error } = await client.storage
      .from(this.bucketName)
      .createSignedUrl(input.objectKey, input.expiresInSeconds ?? 600, {
        ...(input.disposition === 'attachment' ? { download: input.fileName } : {}),
      });

    if (error || !data?.signedUrl) {
      throw new HttpError(
        500,
        'SIGNED_READ_URL_FAILED',
        error?.message ?? 'Failed to generate signed URL.',
      );
    }
    return data.signedUrl;
  }

  async deleteObject(objectKey: string): Promise<void> {
    const client = this.requireClient();
    await client.storage.from(this.bucketName).remove([objectKey]).catch(() => undefined);
  }

  async checkHealth(): Promise<'healthy' | 'unconfigured' | 'error'> {
    if (!this.client || !this.bucketName) return 'unconfigured';
    try {
      const { data, error } = await this.client.storage.getBucket(this.bucketName);
      if (error || !data || data.public) return 'error';
      return 'healthy';
    } catch {
      return 'error';
    }
  }
}
