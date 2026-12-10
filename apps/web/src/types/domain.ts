export type UserRole = 'ADMIN' | 'MEMBER';
export type AccountStatus = 'ACTIVE' | 'INACTIVE' | 'INVITED';
export type FileCategory = 'photo' | 'video' | 'document' | 'archive' | 'other';

export interface MemberProfile {
  id: string;
  authUserId: string;
  fullName: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  createdAt: string;
  updatedAt: string;
}

export interface StorageUsageSummary {
  usedBytes: number;
  maxStorageBytes: number;
  remainingBytes: number;
  usagePercent: number;
  warningLevel: 0 | 70 | 85 | 95 | 100;
  maxFileSizeBytes: number;
  maxDailyUploadBytes: number;
  maxConcurrentUploads: number;
  allowedExtensions: string[];
  quotaReached: boolean;
}

export interface SharedFileItem {
  id: string;
  originalFileName: string;
  objectKey: string;
  mimeType: string;
  fileExtension: string;
  category: FileCategory;
  fileSizeBytes: number;
  uploadedBy: string;
  uploaderName: string;
  uploadStatus: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ActivityLogItem {
  id: string;
  memberId: string;
  memberName: string;
  fileId: string | null;
  fileName: string | null;
  actionType: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface DashboardSummary {
  members: {
    total: number;
    active: number;
    inactive: number;
  };
  files: {
    total: number;
    uploadedToday: number;
  };
  storage: StorageUsageSummary;
  transfers: {
    totalUploadBytes: number;
    totalDownloadBytes: number;
    totalDownloadsCount: number;
  };
  recentFiles: SharedFileItem[];
  recentActivity: ActivityLogItem[];
}

export interface PaginatedResponse<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}
