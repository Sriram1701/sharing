import { AlertTriangle, HardDrive } from 'lucide-react';
import { formatBytes } from '@/lib/format';
import type { StorageUsageSummary } from '@/types/domain';

export function StorageUsageCard({ storage }: { storage: StorageUsageSummary }) {
  const percent = Math.max(0, Math.min(100, Math.round(storage.usagePercent)));
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (percent / 100) * circumference;

  const ringColor =
    storage.warningLevel >= 95
      ? '#DC2626'
      : storage.warningLevel >= 85
        ? '#D97706'
        : '#2563EB';

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">Storage Usage</h2>
        <HardDrive className="h-4 w-4 text-slate-400" />
      </div>

      <div className="mt-4 flex items-center gap-5">
        <div className="relative flex h-28 w-28 shrink-0 items-center justify-center">
          <svg className="h-28 w-28 -rotate-90" viewBox="0 0 104 104">
            <circle
              cx="52"
              cy="52"
              r={radius}
              stroke="currentColor"
              strokeWidth="10"
              fill="none"
              className="text-slate-200 dark:text-slate-800"
            />
            <circle
              cx="52"
              cy="52"
              r={radius}
              stroke={ringColor}
              strokeWidth="10"
              strokeLinecap="round"
              fill="none"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
            />
          </svg>
          <span className="absolute text-xl font-bold text-slate-900 dark:text-slate-100">
            {percent}%
          </span>
        </div>

        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {formatBytes(storage.usedBytes)} / {formatBytes(storage.maxStorageBytes)}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {formatBytes(storage.remainingBytes)} remaining
          </p>
          <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full rounded-full transition-all"
              style={{ width: `${percent}%`, backgroundColor: ringColor }}
            />
          </div>
        </div>
      </div>

      {storage.warningLevel >= 70 ? (
        <div
          className={`mt-4 flex items-start gap-2.5 rounded-xl p-3 text-xs ${
            storage.warningLevel >= 95
              ? 'bg-red-50 text-red-800 dark:bg-red-950/50 dark:text-red-200'
              : 'bg-blue-50 text-blue-900 dark:bg-blue-950/50 dark:text-blue-200'
          }`}
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">{storage.warningLevel}% usage warning</p>
            <p className="mt-0.5 opacity-90">
              {storage.quotaReached
                ? 'Storage limit reached. New uploads are blocked while existing files remain accessible.'
                : 'Consider cleaning up old or redundant files to keep team space available.'}
            </p>
          </div>
        </div>
      ) : null}
    </section>
  );
}
