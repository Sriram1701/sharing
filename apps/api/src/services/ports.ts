export type UserRole = 'ADMIN' | 'DOCTOR' | 'MEMBER';
export type AccountStatus = 'ACTIVE' | 'INACTIVE' | 'INVITED';
export type FileScope = 'SHARED' | 'PATIENT';

export interface ProfileRecord {
  id: string;
  authUserId: string;
  fullName: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  createdAt: string;
  updatedAt: string;
}

export interface FileRecord {
  id: string;
  originalFileName: string;
  objectKey: string;
  mimeType: string;
  fileExtension: string;
  fileSizeBytes: number;
  uploadedBy: string;
  uploaderName: string;
  uploadStatus: 'COMPLETED' | 'FAILED' | 'DELETED';
  scope: FileScope;
  checksum: string | null;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface UploadSessionRecord {
  id: string;
  memberId: string;
  fileName: string;
  objectKey: string;
  uploadStatus: 'INITIATED' | 'UPLOADING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  scope: FileScope;
  fileSizeBytes: number;
  idempotencyKey: string | null;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface ActivityLogRecord {
  id: string;
  memberId: string;
  memberName: string;
  fileId: string | null;
  fileName: string | null;
  actionType: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface StorageSettingsRecord {
  maxStorageBytes: number;
  warningThreshold: number;
  maxFileSizeBytes: number;
  maxDailyUploadBytes: number;
  maxConcurrentUploads: number;
  allowedExtensions: string[];
  updatedAt: string;
}

export interface InvitationRecord {
  id: string;
  email: string;
  fullName: string | null;
  role: UserRole;
  invitationStatus: 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';
  invitedBy: string;
  expiresAt: string;
  createdAt: string;
}

export interface FileQueryOptions {
  page: number;
  pageSize: number;
  sort: 'newest' | 'oldest' | 'name' | 'size';
  scope?: FileScope;
  extensions?: string[];
  uploadedBy?: string;
  search?: string;
  dateFrom?: string;
  recentOnly?: boolean;
  downloadedOnly?: boolean;
}

export interface PatientRecord {
  id: string;
  patientName: string;
  patientReferenceId: string;
  referenceInfo: string | null;
  consentRecorded: boolean;
  createdBy: string;
  status: 'ACTIVE' | 'ARCHIVED';
  createdAt: string;
  updatedAt: string;
}

export interface PatientSummaryRecord extends PatientRecord {
  latestVisitDate: string | null;
  latestDiseaseName: string | null;
  latestDiseaseStage: string | null;
  totalVisits: number;
  totalPhotos: number;
  totalVideos: number;
}

export interface PatientMediaRecord {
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

export interface PatientVisitRecord {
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
  media: PatientMediaRecord[];
}

export interface PatientDetailRecord extends PatientSummaryRecord {
  visits: PatientVisitRecord[];
}

export interface PatientQueryOptions {
  page: number;
  pageSize: number;
  search?: string;
  disease?: string;
  status?: 'ACTIVE' | 'ARCHIVED';
  sort: 'latest_visit' | 'newest' | 'name' | 'media';
}

export interface AuthAdminPort {
  verifyAccessToken(token: string): Promise<{ authUserId: string; email: string } | null>;
  createUser(input: {
    email: string;
    password: string;
    fullName: string;
    emailConfirm?: boolean;
  }): Promise<{ authUserId: string }>;
  inviteUserByEmail(input: {
    email: string;
    fullName: string;
    redirectTo?: string;
  }): Promise<{ authUserId: string }>;
  generateRecoveryLink(email: string): Promise<{ actionLink: string | null }>;
  revokeUserSessions(authUserId: string): Promise<void>;
}

export interface StoragePort {
  createResumableUploadUrl(input: {
    objectKey: string;
    contentType: string;
    origin?: string;
  }): Promise<string>;
  getObjectMetadata(objectKey: string): Promise<{ exists: boolean; sizeBytes: number; contentType: string | null }>;
  generateSignedReadUrl(input: {
    objectKey: string;
    fileName: string;
    disposition: 'inline' | 'attachment';
    expiresInSeconds?: number;
    baseUrl?: string;
  }): Promise<string>;
  deleteObject(objectKey: string): Promise<void>;
  checkHealth(): Promise<'healthy' | 'unconfigured' | 'error'>;
}

export interface DatabasePort {
  checkHealth(): Promise<'healthy' | 'unconfigured' | 'error'>;
  countAdmins(): Promise<number>;
  getProfileByAuthUserId(authUserId: string): Promise<ProfileRecord | null>;
  getProfileById(id: string): Promise<ProfileRecord | null>;
  getProfileByEmail(email: string): Promise<ProfileRecord | null>;
  createProfile(input: {
    authUserId: string;
    fullName: string;
    email: string;
    role: UserRole;
    status: AccountStatus;
  }): Promise<ProfileRecord>;
  updateProfile(
    id: string,
    patch: Partial<Pick<ProfileRecord, 'fullName' | 'role' | 'status'>>,
  ): Promise<ProfileRecord>;
  listProfiles(input: { page: number; pageSize: number; activeOnly?: boolean }): Promise<{
    items: ProfileRecord[];
    totalCount: number;
  }>;
  getMemberStats(): Promise<{ total: number; active: number; inactive: number }>;

  createInvitation(input: {
    email: string;
    fullName: string | null;
    role: UserRole;
    invitedBy: string;
    expiresAt: string;
  }): Promise<InvitationRecord>;
  listInvitations(page: number, pageSize: number): Promise<{
    items: InvitationRecord[];
    totalCount: number;
  }>;

  getStorageUsage(): Promise<{
    usedBytes: number;
    pendingBytes: number;
    settings: StorageSettingsRecord;
  }>;
  updateStorageSettings(
    patch: Partial<Omit<StorageSettingsRecord, 'updatedAt'>>,
  ): Promise<StorageSettingsRecord>;

  reserveUploadSession(input: {
    sessionId: string;
    memberId: string;
    fileName: string;
    objectKey: string;
    fileSizeBytes: number;
    idempotencyKey: string | null;
    expiresAt: string;
    scope?: FileScope;
  }): Promise<{ allowed: boolean; reason: string; sessionId: string | null }>;
  getUploadSessionById(id: string): Promise<UploadSessionRecord | null>;
  updateUploadSessionStatus(
    id: string,
    status: UploadSessionRecord['uploadStatus'],
  ): Promise<UploadSessionRecord>;
  cleanupExpiredUploadSessions(): Promise<UploadSessionRecord[]>;

  createFile(input: {
    id: string;
    originalFileName: string;
    objectKey: string;
    mimeType: string;
    fileExtension: string;
    fileSizeBytes: number;
    uploadedBy: string;
    scope?: FileScope;
    checksum?: string | null;
    description?: string | null;
  }): Promise<FileRecord>;
  getFileById(id: string): Promise<FileRecord | null>;
  listFiles(options: FileQueryOptions): Promise<{ items: FileRecord[]; totalCount: number }>;
  softDeleteFile(id: string): Promise<void>;
  getFileStats(): Promise<{
    totalFiles: number;
    uploadedToday: number;
    totalUploadBytes: number;
  }>;

  // Patient Records module
  getPatientDashboardSummary(): Promise<{
    totalPatients: number;
    totalVisits: number;
    totalPhotos: number;
    totalVideos: number;
    recentActivity: ActivityLogRecord[];
  }>;
  listPatients(options: PatientQueryOptions): Promise<{
    items: PatientSummaryRecord[];
    totalCount: number;
  }>;
  getPatientById(id: string): Promise<PatientRecord | null>;
  getPatientByReferenceId(referenceId: string): Promise<PatientRecord | null>;
  createPatient(input: {
    patientName: string;
    patientReferenceId: string;
    referenceInfo?: string | null;
    consentRecorded?: boolean;
    createdBy: string;
  }): Promise<PatientRecord>;
  updatePatient(
    id: string,
    patch: Partial<Pick<PatientRecord, 'patientName' | 'referenceInfo' | 'status'>>,
  ): Promise<PatientRecord>;
  getPatientDetail(id: string): Promise<PatientDetailRecord | null>;
  createPatientVisit(input: {
    patientId: string;
    diseaseName: string;
    diseaseStage: string;
    visitDate?: string;
    doctorId: string;
    medicalNotes?: string | null;
  }): Promise<PatientVisitRecord>;
  getPatientVisitById(id: string): Promise<PatientVisitRecord | null>;
  updatePatientVisit(
    id: string,
    patch: Partial<Pick<PatientVisitRecord, 'diseaseName' | 'diseaseStage' | 'visitDate' | 'medicalNotes'>>,
  ): Promise<PatientVisitRecord>;
  attachPatientMedia(input: {
    patientId: string;
    visitId: string;
    fileId: string;
    mediaType: 'photo' | 'video';
    originalFilename: string;
    uploadedBy: string;
  }): Promise<PatientMediaRecord>;
  getPatientMediaById(id: string): Promise<(PatientMediaRecord & { objectKey: string }) | null>;
  deletePatientMedia(id: string): Promise<void>;

  recordActivity(input: {
    memberId: string;
    fileId?: string | null;
    actionType: string;
    metadata?: Record<string, unknown>;
  }): Promise<void>;
  listActivity(input: {
    page: number;
    pageSize: number;
    memberId?: string;
    actionType?: string;
  }): Promise<{ items: ActivityLogRecord[]; totalCount: number }>;
  getDownloadStats(): Promise<{ totalDownloadsCount: number; totalDownloadBytes: number }>;
}
