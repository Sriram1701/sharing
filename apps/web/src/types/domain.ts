export type UserRole = 'ADMIN' | 'DOCTOR' | 'MEMBER';
export type AccountStatus = 'ACTIVE' | 'INACTIVE' | 'INVITED';
export type FileCategory = 'photo' | 'video' | 'document' | 'archive' | 'other';
export type FileScope = 'SHARED' | 'PATIENT';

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

export interface PatientSummaryItem {
  id: string;
  patientName: string;
  patientReferenceId: string;
  referenceInfo: string | null;
  consentRecorded: boolean;
  createdBy: string;
  status: 'ACTIVE' | 'ARCHIVED';
  createdAt: string;
  updatedAt: string;
  latestVisitDate: string | null;
  latestDiseaseName: string | null;
  latestDiseaseStage: string | null;
  totalVisits: number;
  totalPhotos: number;
  totalVideos: number;
}

export interface PatientMediaItem {
  id: string;
  patientId: string;
  visitId: string;
  fileId: string;
  mediaType: 'photo' | 'video';
  originalFilename: string;
  mimeType: string;
  fileExtension: string;
  fileSizeBytes: number;
  uploadedBy: string;
  uploaderName: string;
  uploadedAt: string;
}

export interface PatientVisitItem {
  id: string;
  patientId: string;
  visitNumber: number;
  diseaseName: string;
  diseaseStage: string;
  visitDate: string;
  doctorId: string;
  doctorName: string;
  medicalNotes: string | null;
  createdAt: string;
  updatedAt: string;
  media: PatientMediaItem[];
}

export interface PatientDetailItem extends PatientSummaryItem {
  visits: PatientVisitItem[];
}

export interface PatientDashboardSummary {
  totalPatients: number;
  totalVisits: number;
  totalPhotos: number;
  totalVideos: number;
  recentActivity: ActivityLogItem[];
}
