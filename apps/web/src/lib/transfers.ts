import { apiRequest } from '@/lib/api';
import type { FileScope, PatientMediaItem, SharedFileItem } from '@/types/domain';

const CHUNK_SIZE_BYTES = 8 * 1024 * 1024; // 8 MiB (multiple of 256 KiB required by GCS)
const IN_MEMORY_DOWNLOAD_LIMIT_BYTES = 50 * 1024 * 1024; // Avoid loading large videos into JS memory

export interface InitiateUploadResponse {
  uploadSessionId: string;
  fileId: string;
  objectKey: string;
  resumableUploadUrl: string;
  uploadStrategy?: 'gcs-resumable' | 'supabase-signed-put';
  expiresAt: string;
}

export interface UploadControllerCallbacks {
  onStatus: (
    status: 'initiating' | 'uploading' | 'completing' | 'completed' | 'failed' | 'cancelled',
    errorMessage?: string,
  ) => void;
  onProgress: (percent: number) => void;
  onSessionCreated?: (session: InitiateUploadResponse) => void;
}

async function probeUploadedOffset(resumableUploadUrl: string, totalSize: number): Promise<number> {
  const res = await fetch(resumableUploadUrl, {
    method: 'PUT',
    headers: {
      'Content-Range': `bytes */${totalSize}`,
    },
  });
  if (res.status === 200 || res.status === 201) {
    return totalSize;
  }
  if (res.status === 308) {
    const range = res.headers.get('Range');
    if (!range) return 0;
    const match = /bytes=0-(\d+)/.exec(range);
    return match ? Number(match[1]) + 1 : 0;
  }
  return 0;
}

function uploadChunkWithProgress(
  url: string,
  chunk: Blob,
  start: number,
  end: number,
  total: number,
  signal: AbortSignal,
  onChunkProgress: (loadedInChunk: number) => void,
): Promise<{ status: number }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url, true);
    xhr.setRequestHeader('Content-Range', `bytes ${start}-${end}/${total}`);

    const onAbort = () => xhr.abort();
    signal.addEventListener('abort', onAbort, { once: true });

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable) {
        onChunkProgress(evt.loaded);
      }
    };

    xhr.onload = () => {
      signal.removeEventListener('abort', onAbort);
      resolve({ status: xhr.status });
    };

    xhr.onerror = () => {
      signal.removeEventListener('abort', onAbort);
      reject(new Error('Network interruption while uploading chunk.'));
    };

    xhr.onabort = () => {
      signal.removeEventListener('abort', onAbort);
      reject(new DOMException('Upload cancelled', 'AbortError'));
    };

    xhr.send(chunk);
  });
}

export async function runDirectResumableUpload(params: {
  file: File;
  idempotencyKey: string;
  scope?: FileScope;
  existingSession?: InitiateUploadResponse;
  signal: AbortSignal;
  callbacks: UploadControllerCallbacks;
}): Promise<{ file: SharedFileItem; session: InitiateUploadResponse }> {
  const { file, idempotencyKey, scope = 'SHARED', signal, callbacks } = params;

  let session = params.existingSession;
  if (!session) {
    callbacks.onStatus('initiating');
    session = await apiRequest<InitiateUploadResponse>('/api/uploads/initiate', {
      method: 'POST',
      body: JSON.stringify({
        fileName: file.name,
        mimeType: file.type || 'application/octet-stream',
        fileSizeBytes: file.size,
        scope,
        idempotencyKey,
      }),
      signal,
    });
    callbacks.onSessionCreated?.(session);
  }

  callbacks.onStatus('uploading');

  if (session.uploadStrategy === 'supabase-signed-put') {
    await new Promise<void>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('PUT', session.resumableUploadUrl, true);
      xhr.setRequestHeader('x-upsert', 'true');

      const onAbort = () => xhr.abort();
      signal.addEventListener('abort', onAbort, { once: true });

      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && evt.total > 0) {
          callbacks.onProgress(Math.min(99, Math.round((evt.loaded / evt.total) * 100)));
        }
      };

      xhr.onload = () => {
        signal.removeEventListener('abort', onAbort);
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve();
        } else {
          reject(new Error(`Cloud storage upload failed (HTTP ${xhr.status}).`));
        }
      };

      xhr.onerror = () => {
        signal.removeEventListener('abort', onAbort);
        reject(new Error('Network interruption while uploading file.'));
      };

      xhr.onabort = () => {
        signal.removeEventListener('abort', onAbort);
        reject(new DOMException('Upload cancelled', 'AbortError'));
      };

      const form = new FormData();
      form.append('cacheControl', '3600');
      form.append('', file);
      xhr.send(form);
    });
  } else {
    let offset = 0;

    // Recover exact byte offset if retrying an interrupted GCS resumable upload
    if (params.existingSession) {
      offset = await probeUploadedOffset(session.resumableUploadUrl, file.size).catch(() => 0);
      callbacks.onProgress(Math.min(99, Math.round((offset / file.size) * 100)));
    }

    while (offset < file.size) {
      if (signal.aborted) {
        throw new DOMException('Upload cancelled', 'AbortError');
      }

      const end = Math.min(offset + CHUNK_SIZE_BYTES, file.size) - 1;
      const chunk = file.slice(offset, end + 1);

      const { status } = await uploadChunkWithProgress(
        session.resumableUploadUrl,
        chunk,
        offset,
        end,
        file.size,
        signal,
        (loadedInChunk) => {
          const pct = Math.min(99, Math.round(((offset + loadedInChunk) / file.size) * 100));
          callbacks.onProgress(pct);
        },
      );

      if (status === 308 || status === 200 || status === 201) {
        offset = end + 1;
        callbacks.onProgress(Math.min(99, Math.round((offset / file.size) * 100)));
      } else {
        throw new Error(`Cloud storage rejected chunk (HTTP ${status}).`);
      }
    }
  }

  callbacks.onStatus('completing');
  const completed = await apiRequest<{ file: SharedFileItem }>(
    `/api/uploads/${session.uploadSessionId}/complete`,
    {
      method: 'POST',
      body: JSON.stringify({ mimeType: file.type || 'application/octet-stream' }),
      signal,
    },
  );

  callbacks.onProgress(100);
  callbacks.onStatus('completed');
  return { file: completed.file, session };
}

export async function cancelUploadSession(uploadSessionId: string): Promise<void> {
  await apiRequest(`/api/uploads/${uploadSessionId}/cancel`, { method: 'POST' });
}

export async function getSignedFileUrl(
  fileId: string,
  disposition: 'attachment' | 'inline',
): Promise<{ url: string; fileName: string; mimeType: string }> {
  return apiRequest<{ url: string; fileName: string; mimeType: string }>(
    `/api/files/${fileId}/download-url`,
    {
      method: 'POST',
      body: JSON.stringify({ disposition }),
    },
  );
}

export async function getPatientMediaSignedUrl(
  mediaId: string,
  disposition: 'attachment' | 'inline',
): Promise<{ url: string; fileName: string; mimeType: string }> {
  return apiRequest<{ url: string; fileName: string; mimeType: string }>(
    `/api/patients/media/${mediaId}/signed-url`,
    {
      method: 'POST',
      body: JSON.stringify({ disposition }),
    },
  );
}

export async function downloadPatientMedia(
  media: PatientMediaItem,
  onProgress?: (percent: number) => void,
): Promise<void> {
  const { url, fileName } = await getPatientMediaSignedUrl(media.id, 'attachment');

  if (media.fileSizeBytes > IN_MEMORY_DOWNLOAD_LIMIT_BYTES) {
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
    onProgress?.(100);
    return;
  }

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Download failed (HTTP ${response.status}).`);
  }
  const blob = await response.blob();
  triggerBlobSave(blob, fileName);
  onProgress?.(100);
}

export async function downloadSharedFile(
  file: SharedFileItem,
  onProgress?: (percent: number) => void,
): Promise<void> {
  const { url, fileName } = await getSignedFileUrl(file.id, 'attachment');

  // For large files/videos, delegate directly to browser download manager (Signed Response-Disposition preserves filename & avoids RAM spikes)
  if (file.fileSizeBytes > IN_MEMORY_DOWNLOAD_LIMIT_BYTES) {
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
    onProgress?.(100);
    return;
  }

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Download failed (HTTP ${response.status}).`);
  }

  const total = Number(response.headers.get('content-length')) || file.fileSizeBytes;
  const reader = response.body?.getReader();
  if (!reader) {
    const blob = await response.blob();
    triggerBlobSave(blob, fileName);
    onProgress?.(100);
    return;
  }

  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let received = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(new Uint8Array(value));
      received += value.byteLength;
      if (total > 0) {
        onProgress?.(Math.min(100, Math.round((received / total) * 100)));
      }
    }
  }

  const blob = new Blob(chunks, { type: file.mimeType || 'application/octet-stream' });
  triggerBlobSave(blob, fileName);
  onProgress?.(100);
}

function triggerBlobSave(blob: Blob, fileName: string) {
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = blobUrl;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(blobUrl), 5_000);
}
