import { useQuery } from '@tanstack/react-query';
import {
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  HardDrive,
  Image as ImageIcon,
  LayoutGrid,
  List,
  ShieldCheck,
  Users,
  Video,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState, ErrorBanner, PageSkeleton } from '@/components/Common/StateViews';
import { StorageUsageCard } from '@/components/Dashboard/StorageUsageCard';
import { UploadDropzone } from '@/components/Upload/UploadDropzone';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/lib/api';
import { formatBytes, formatRelativeTime } from '@/lib/format';
import type { DashboardSummary, SharedFileItem } from '@/types/domain';

function CategoryIcon({ category }: { category: SharedFileItem['category'] }) {
  switch (category) {
    case 'photo':
      return <ImageIcon className="h-6 w-6 text-blue-600" />;
    case 'video':
      return <Video className="h-6 w-6 text-indigo-600" />;
    case 'archive':
      return <FolderArchive className="h-6 w-6 text-amber-600" />;
    case 'document':
      return <FileSpreadsheet className="h-6 w-6 text-emerald-600" />;
    default:
      return <FileText className="h-6 w-6 text-slate-600" />;
  }
}

export function DashboardPage({
  onFilesSelected,
  onPreviewFile,
  onDownloadFile,
}: {
  onFilesSelected: (files: File[]) => void;
  onPreviewFile: (file: SharedFileItem) => void;
  onDownloadFile: (file: SharedFileItem) => void;
}) {
  const { profile } = useAuth();
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => apiRequest<DashboardSummary>('/api/dashboard'),
  });

  if (isLoading) return <PageSkeleton />;
  if (error) {
    return (
      <ErrorBanner
        message={error instanceof Error ? error.message : 'Failed to load dashboard'}
        onRetry={() => void refetch()}
      />
    );
  }
  if (!data) return null;

  const firstName = profile?.fullName.split(' ')[0] ?? 'Member';

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Main Left Column */}
        <div className="space-y-6 xl:col-span-8">
          {/* Welcome Banner */}
          <section className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-blue-50 via-indigo-50 to-blue-100 p-6 dark:from-slate-900 dark:via-blue-950/60 dark:to-slate-900">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
              Welcome back, {firstName}!
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              Your private shared cloud storage space with TeamVault
            </p>
          </section>

          {/* 4 KPI Cards */}
          <section className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950 dark:text-blue-400">
                  <Users className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-xl font-bold">{data.members.total}</div>
                  <div className="text-xs text-slate-500">Members (Active: {data.members.active})</div>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-400">
                  <FileText className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-xl font-bold">{data.files.total}</div>
                  <div className="text-xs text-slate-500">Files (+{data.files.uploadedToday} today)</div>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-400">
                  <HardDrive className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-xl font-bold">{formatBytes(data.storage.usedBytes)}</div>
                  <div className="text-xs text-slate-500">
                    Used ({Math.round(data.storage.usagePercent)}%)
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-50 text-cyan-600 dark:bg-cyan-950 dark:text-cyan-400">
                  <Download className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-xl font-bold">
                    {formatBytes(data.transfers.totalDownloadBytes)}
                  </div>
                  <div className="text-xs text-slate-500">
                    {data.transfers.totalDownloadsCount} downloads
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Drag & Drop Upload Box */}
          <UploadDropzone
            quotaReached={data.storage.quotaReached}
            onFilesSelected={onFilesSelected}
          />

          {/* Recent Shared Files */}
          <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <h2 className="text-base font-semibold">Recent Shared Files</h2>
                <Link
                  to="/files"
                  className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
                >
                  View all →
                </Link>
              </div>
              <div className="flex items-center gap-1 rounded-xl border border-slate-200 p-1 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                    viewMode === 'grid'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <LayoutGrid className="inline h-3.5 w-3.5" /> Grid
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                    viewMode === 'list'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <List className="inline h-3.5 w-3.5" /> List
                </button>
              </div>
            </div>

            {data.recentFiles.length === 0 ? (
              <EmptyState
                title="No shared files yet"
                description="Upload your first photo, video, document, or archive to share it securely with all active TeamVault members."
              />
            ) : viewMode === 'grid' ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3">
                {data.recentFiles.map((file) => (
                  <div
                    key={file.id}
                    className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/50"
                  >
                    <div className="flex items-start gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white shadow-xs dark:bg-slate-900">
                        <CategoryIcon category={file.category} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{file.originalFileName}</p>
                        <p className="text-xs text-slate-500">
                          {formatBytes(file.fileSizeBytes)} • {formatRelativeTime(file.createdAt)}
                        </p>
                        <p className="truncate text-[11px] text-slate-400">By {file.uploaderName}</p>
                      </div>
                    </div>
                    <div className="mt-3 flex items-center justify-end gap-2 border-t border-slate-200/70 pt-2.5 dark:border-slate-700">
                      <button
                        type="button"
                        onClick={() => onPreviewFile(file)}
                        className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-white dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        <Eye className="h-3.5 w-3.5" /> Preview
                      </button>
                      <button
                        type="button"
                        onClick={() => onDownloadFile(file)}
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700"
                      >
                        <Download className="h-3.5 w-3.5" /> Download
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {data.recentFiles.map((file) => (
                  <div key={file.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <CategoryIcon category={file.category} />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{file.originalFileName}</p>
                        <p className="text-xs text-slate-500">
                          {formatBytes(file.fileSizeBytes)} • {file.uploaderName} •{' '}
                          {formatRelativeTime(file.createdAt)}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onPreviewFile(file)}
                        className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                        aria-label={`Preview ${file.originalFileName}`}
                      >
                        <Eye className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDownloadFile(file)}
                        className="rounded-lg bg-blue-600 p-1.5 text-white hover:bg-blue-700"
                        aria-label={`Download ${file.originalFileName}`}
                      >
                        <Download className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right Summary Rail */}
        <div className="space-y-6 xl:col-span-4">
          <StorageUsageCard storage={data.storage} />

          <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-semibold">Recent Activity</h2>
              <Link
                to="/activity"
                className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
              >
                View All →
              </Link>
            </div>
            {data.recentActivity.length === 0 ? (
              <p className="text-xs text-slate-500">No recorded activity yet.</p>
            ) : (
              <ul className="space-y-3">
                {data.recentActivity.map((item) => (
                  <li key={item.id} className="flex items-start gap-3 text-xs">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-50 font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                      {item.memberName.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-slate-800 dark:text-slate-200">
                        <span className="font-semibold">{item.memberName}</span>{' '}
                        <span className="text-slate-500">{item.actionType.replace(/_/g, ' ').toLowerCase()}</span>
                        {item.fileName ? (
                          <span className="font-medium"> {item.fileName}</span>
                        ) : null}
                      </p>
                      <p className="text-[11px] text-slate-400">{formatRelativeTime(item.createdAt)}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {/* Platform Status Footer */}
      <footer className="grid grid-cols-2 gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 text-xs shadow-xs md:grid-cols-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2.5">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
          <div>
            <div className="font-semibold">Secure & Private</div>
            <div className="text-slate-500">Private GCS & RLS</div>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
          <div>
            <div className="font-semibold">Cross-Platform</div>
            <div className="text-slate-500">Android • iOS • Desktop</div>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600" />
          <div>
            <div className="font-semibold">PWA Ready</div>
            <div className="text-slate-500">Install on any device</div>
          </div>
        </div>
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-5 w-5 shrink-0 text-blue-600" />
          <div>
            <div className="font-semibold">Google Cloud Storage</div>
            <div className="text-slate-500">Direct signed transfers</div>
          </div>
        </div>
      </footer>
    </div>
  );
}
