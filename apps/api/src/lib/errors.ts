export class HttpError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export type WarningLevel = 0 | 70 | 85 | 95 | 100;

export function computeWarningLevel(usagePercent: number): WarningLevel {
  if (usagePercent >= 100) return 100;
  if (usagePercent >= 95) return 95;
  if (usagePercent >= 85) return 85;
  if (usagePercent >= 70) return 70;
  return 0;
}

export function formatStorageUsage(input: {
  usedBytes: number;
  maxStorageBytes: number;
  maxFileSizeBytes: number;
  maxDailyUploadBytes: number;
  maxConcurrentUploads: number;
  allowedExtensions: string[];
}) {
  const usedBytes = Math.max(0, input.usedBytes);
  const maxStorageBytes = Math.max(1, input.maxStorageBytes);
  const remainingBytes = Math.max(0, maxStorageBytes - usedBytes);
  const usagePercent = Math.min(100, (usedBytes / maxStorageBytes) * 100);
  const warningLevel = computeWarningLevel(usagePercent);

  return {
    usedBytes,
    maxStorageBytes,
    remainingBytes,
    usagePercent: Number(usagePercent.toFixed(2)),
    warningLevel,
    maxFileSizeBytes: input.maxFileSizeBytes,
    maxDailyUploadBytes: input.maxDailyUploadBytes,
    maxConcurrentUploads: input.maxConcurrentUploads,
    allowedExtensions: input.allowedExtensions,
    quotaReached: usedBytes >= maxStorageBytes,
  };
}
