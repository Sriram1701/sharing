export type UserRole = 'ADMIN' | 'DOCTOR' | 'MEMBER';
export type AccountStatus = 'ACTIVE' | 'INACTIVE' | 'INVITED';

export type FileCategory = 'photo' | 'video' | 'document' | 'archive' | 'other';
export type FileScope = 'SHARED' | 'PATIENT';
export type UploadStatus = 'INITIATED' | 'UPLOADING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';

export type ActivityActionType =
  | 'MEMBER_INVITED'
  | 'MEMBER_CREATED'
  | 'MEMBER_ACTIVATED'
  | 'MEMBER_DEACTIVATED'
  | 'MEMBER_ROLE_UPDATED'
  | 'MEMBER_ACCESS_RESET'
  | 'UPLOAD_INITIATED'
  | 'UPLOAD_COMPLETED'
  | 'UPLOAD_FAILED'
  | 'UPLOAD_CANCELLED'
  | 'FILE_PREVIEWED'
  | 'FILE_DOWNLOADED'
  | 'FILE_DELETED'
  | 'STORAGE_SETTINGS_UPDATED'
  | 'QUOTA_WARNING_TRIGGERED'
  | 'PATIENT_CREATED'
  | 'PATIENT_UPDATED'
  | 'PATIENT_VISIT_CREATED'
  | 'PATIENT_VISIT_UPDATED'
  | 'PATIENT_MEDIA_UPLOADED'
  | 'PATIENT_MEDIA_PREVIEWED'
  | 'PATIENT_MEDIA_DOWNLOADED'
  | 'PATIENT_MEDIA_DELETED';

export interface FormatRule {
  extension: string;
  category: FileCategory;
  mimeTypes: readonly string[];
  previewable: boolean;
}

export const SUPPORTED_FILE_FORMATS: readonly FormatRule[] = [
  // Images
  { extension: 'jpg', category: 'photo', mimeTypes: ['image/jpeg'], previewable: true },
  { extension: 'jpeg', category: 'photo', mimeTypes: ['image/jpeg'], previewable: true },
  { extension: 'png', category: 'photo', mimeTypes: ['image/png'], previewable: true },
  { extension: 'webp', category: 'photo', mimeTypes: ['image/webp'], previewable: true },
  { extension: 'gif', category: 'photo', mimeTypes: ['image/gif'], previewable: true },
  // Videos
  { extension: 'mp4', category: 'video', mimeTypes: ['video/mp4'], previewable: true },
  { extension: 'mov', category: 'video', mimeTypes: ['video/quicktime'], previewable: true },
  { extension: 'avi', category: 'video', mimeTypes: ['video/x-msvideo', 'video/avi'], previewable: false },
  { extension: 'mkv', category: 'video', mimeTypes: ['video/x-matroska'], previewable: false },
  // Documents
  { extension: 'pdf', category: 'document', mimeTypes: ['application/pdf'], previewable: true },
  { extension: 'doc', category: 'document', mimeTypes: ['application/msword'], previewable: false },
  {
    extension: 'docx',
    category: 'document',
    mimeTypes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    previewable: false,
  },
  { extension: 'xls', category: 'document', mimeTypes: ['application/vnd.ms-excel'], previewable: false },
  {
    extension: 'xlsx',
    category: 'document',
    mimeTypes: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    previewable: false,
  },
  { extension: 'ppt', category: 'document', mimeTypes: ['application/vnd.ms-powerpoint'], previewable: false },
  {
    extension: 'pptx',
    category: 'document',
    mimeTypes: ['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
    previewable: false,
  },
  { extension: 'txt', category: 'document', mimeTypes: ['text/plain'], previewable: true },
  { extension: 'csv', category: 'document', mimeTypes: ['text/csv', 'application/csv'], previewable: true },
  // Archives
  { extension: 'zip', category: 'archive', mimeTypes: ['application/zip', 'application/x-zip-compressed'], previewable: false },
  { extension: 'rar', category: 'archive', mimeTypes: ['application/vnd.rar', 'application/x-rar-compressed'], previewable: false },
] as const;

export const STORAGE_WARNING_THRESHOLDS = [70, 85, 95, 100] as const;
export type StorageWarningThreshold = (typeof STORAGE_WARNING_THRESHOLDS)[number];

export const DEFAULT_PAGINATION = {
  page: 1,
  pageSize: 24,
  maxPageSize: 100,
} as const;

export const DEFAULT_QUOTA_DEFAULTS = {
  // 1 TB decimal or binary target; configurable by Admin in storage_settings
  maxStorageBytes: 1024 * 1024 * 1024 * 1024, // 1 TiB
  maxFileSizeBytes: 5 * 1024 * 1024 * 1024, // 5 GiB
  maxDailyUploadBytes: 50 * 1024 * 1024 * 1024, // 50 GiB/day default safety cap
  maxConcurrentUploads: 3,
  warningThresholdPercent: 70,
} as const;

export function getExtensionFromFilename(filename: string): string {
  const trimmed = filename.trim();
  const lastDot = trimmed.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === trimmed.length - 1) return '';
  return trimmed.slice(lastDot + 1).toLowerCase();
}

export function resolveFileCategory(extension: string): FileCategory {
  const normalized = extension.trim().toLowerCase();
  const found = SUPPORTED_FILE_FORMATS.find((f) => f.extension === normalized);
  return found ? found.category : 'other';
}

export function buildGcsObjectKey(fileId: string, date: Date = new Date()): string {
  const year = String(date.getUTCFullYear());
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `teamvault/shared/${year}/${month}/${fileId}`;
}
