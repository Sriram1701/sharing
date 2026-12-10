import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Trash2,
  Video,
} from 'lucide-react';
import { useState } from 'react';
import {
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  PageSkeleton,
} from '@/components/Common/StateViews';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/lib/api';
import { formatBytes, formatDateTime } from '@/lib/format';
import type { FileCategory, PaginatedResponse, SharedFileItem } from '@/types/domain';

type SortOrder = 'newest' | 'oldest' | 'name' | 'size';

function FileTypeBadge({ category, extension }: { category: FileCategory; extension: string }) {
  const icon =
    category === 'photo' ? (
      <ImageIcon className="h-5 w-5 text-blue-600" />
    ) : category === 'video' ? (
      <Video className="h-5 w-5 text-indigo-600" />
    ) : category === 'archive' ? (
      <FolderArchive className="h-5 w-5 text-amber-600" />
    ) : category === 'document' ? (
      <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
    ) : (
      <FileText className="h-5 w-5 text-slate-500" />
    );

  return (
    <div className="flex items-center gap-2">
      <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800">
        {icon}
      </div>
      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
        {extension || 'file'}
      </span>
    </div>
  );
}

export function FilesPage({
  title,
  category,
  mineOnly = false,
  recentOnly = false,
  downloadsView = false,
  searchQuery,
  onPreviewFile,
  onDownloadFile,
}: {
  title: string;
  category?: FileCategory;
  mineOnly?: boolean;
  recentOnly?: boolean;
  downloadsView?: boolean;
  searchQuery: string;
  onPreviewFile: (file: SharedFileItem) => void;
  onDownloadFile: (file: SharedFileItem) => void;
}) {
  const { profile } = useAuth();
  const queryClient = useQueryClient();

  const [page, setPage] = useState(1);
  const [sort, setSort] = useState<SortOrder>('newest');
  const [dateFrom, setDateFrom] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [fileToDelete, setFileToDelete] = useState<SharedFileItem | null>(null);

  const queryParams = new URLSearchParams({
    page: String(page),
    pageSize: '24',
    sort,
  });
  if (category) queryParams.set('category', category);
  if (mineOnly) queryParams.set('mine', 'true');
  if (recentOnly) queryParams.set('recent', 'true');
  if (downloadsView) queryParams.set('downloaded', 'true');
  if (searchQuery.trim()) queryParams.set('search', searchQuery.trim());
  if (dateFrom) queryParams.set('dateFrom', dateFrom);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['files', { category, mineOnly, recentOnly, downloadsView, page, sort, searchQuery, dateFrom }],
    queryFn: () => apiRequest<PaginatedResponse<SharedFileItem>>(`/api/files?${queryParams.toString()}`),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiRequest<{ deleted: boolean }>(`/api/files/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setFileToDelete(null);
      void queryClient.invalidateQueries({ queryKey: ['files'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  if (isLoading) return <PageSkeleton rows={4} />;
  if (error) {
    return (
      <ErrorBanner
        message={error instanceof Error ? error.message : 'Unable to load files'}
        onRetry={() => void refetch()}
      />
    );
  }

  const files = data?.items ?? [];
  const totalPages = Math.max(1, data?.totalPages ?? 1);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h1 className="text-lg font-bold">{title}</h1>
          <p className="text-xs text-slate-500">
            {data?.totalCount ?? 0} total item(s) • Shared team library
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            aria-label="Filter from date"
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
          />

          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as SortOrder);
              setPage(1);
            }}
            aria-label="Sort files"
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
          >
            <option value="newest">Sort: Newest</option>
            <option value="oldest">Sort: Oldest</option>
            <option value="name">Sort: Filename</option>
            <option value="size">Sort: File size</option>
          </select>

          <div className="flex items-center rounded-xl border border-slate-200 p-0.5 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                viewMode === 'grid' ? 'bg-blue-600 text-white' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <LayoutGrid className="inline h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                viewMode === 'list' ? 'bg-blue-600 text-white' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <List className="inline h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {files.length === 0 ? (
        <EmptyState
          title="No matching files found"
          description="Try clearing your search or date filter, or upload a new file to share with your team."
        />
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {files.map((file) => {
            const { date, time } = formatDateTime(file.createdAt);
            const canDelete = profile?.role === 'ADMIN' || profile?.id === file.uploadedBy;
            return (
              <article
                key={file.id}
                className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs transition hover:border-blue-300 dark:border-slate-800 dark:bg-slate-900"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <FileTypeBadge category={file.category} extension={file.fileExtension} />
                    <span className="text-xs font-medium text-slate-500">
                      {formatBytes(file.fileSizeBytes)}
                    </span>
                  </div>
                  <h3
                    className="mt-3 truncate text-sm font-semibold text-slate-900 dark:text-slate-100"
                    title={file.originalFileName}
                  >
                    {file.originalFileName}
                  </h3>
                  <p className="mt-1 truncate text-xs text-slate-500">By {file.uploaderName}</p>
                  <p className="text-[11px] text-slate-400">
                    {date} • {time}
                  </p>
                </div>

                <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onPreviewFile(file)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                    >
                      <Eye className="h-3.5 w-3.5" /> Preview
                    </button>
                    <button
                      type="button"
                      onClick={() => onDownloadFile(file)}
                      className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {canDelete ? (
                    <button
                      type="button"
                      onClick={() => setFileToDelete(file)}
                      aria-label={`Delete ${file.originalFileName}`}
                      className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200/80 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800/60">
              <tr>
                <th className="px-4 py-3 font-semibold">File</th>
                <th className="px-4 py-3 font-semibold">Size</th>
                <th className="px-4 py-3 font-semibold">Uploaded By</th>
                <th className="px-4 py-3 font-semibold">Date</th>
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {files.map((file) => {
                const { date, time } = formatDateTime(file.createdAt);
                const canDelete = profile?.role === 'ADMIN' || profile?.id === file.uploadedBy;
                return (
                  <tr key={file.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {file.originalFileName}
                      </div>
                      <div className="text-xs uppercase text-slate-400">{file.fileExtension}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                      {formatBytes(file.fileSizeBytes)}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                      {file.uploaderName}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {date} {time}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onPreviewFile(file)}
                          className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-100 dark:border-slate-700"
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
                        {canDelete ? (
                          <button
                            type="button"
                            onClick={() => setFileToDelete(file)}
                            className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50"
                            aria-label={`Delete ${file.originalFileName}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 ? (
        <div className="flex items-center justify-between rounded-2xl border border-slate-200/80 bg-white px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-900">
          <span className="text-slate-500">
            Page {page} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 font-medium disabled:opacity-40 dark:border-slate-700"
            >
              <ChevronLeft className="h-4 w-4" /> Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 font-medium disabled:opacity-40 dark:border-slate-700"
            >
              Next <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(fileToDelete)}
        title="Delete file from TeamVault?"
        message={
          fileToDelete
            ? `"${fileToDelete.originalFileName}" will be permanently removed from Google Cloud Storage and hidden from all members.`
            : ''
        }
        confirmLabel="Delete File"
        destructive
        busy={deleteMutation.isPending}
        onCancel={() => setFileToDelete(null)}
        onConfirm={() => {
          if (fileToDelete) deleteMutation.mutate(fileToDelete.id);
        }}
      />
    </div>
  );
}
