import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { PageSkeleton } from '@/components/Common/StateViews';
import { FilePreviewModal } from '@/components/Files/FilePreviewModal';
import { AppShell } from '@/components/Layout/AppShell';
import { UploadQueueDrawer, type UploadTaskItem } from '@/components/Upload/UploadDropzone';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { ThemeProvider } from '@/context/ThemeContext';
import {
  cancelUploadSession,
  downloadSharedFile,
  runDirectResumableUpload,
  type InitiateUploadResponse,
} from '@/lib/transfers';
import { ActivityPage } from '@/pages/ActivityPage';
import { AdminPage } from '@/pages/AdminPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { FilesPage } from '@/pages/FilesPage';
import { LoginPage } from '@/pages/LoginPage';
import { MembersPage } from '@/pages/MembersPage';
import { PatientDetailPage } from '@/pages/PatientDetailPage';
import { PatientsPage } from '@/pages/PatientsPage';
import { SettingsPage } from '@/pages/SettingsPage';
import type { SharedFileItem } from '@/types/domain';

interface InternalUploadState extends UploadTaskItem {
  idempotencyKey: string;
  session?: InitiateUploadResponse;
}

function ProtectedRoute({
  children,
  adminOnly = false,
  clinicalOnly = false,
}: {
  children: ReactNode;
  adminOnly?: boolean;
  clinicalOnly?: boolean;
}) {
  const { loading, isAuthenticated, isPasswordRecovery, profile } = useAuth();
  if (loading) {
    return (
      <div className="mx-auto max-w-6xl p-6">
        <PageSkeleton />
      </div>
    );
  }
  if (isPasswordRecovery) {
    return <Navigate to="/login?mode=reset" replace />;
  }
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  if (adminOnly && profile?.role !== 'ADMIN') {
    return <Navigate to="/dashboard" replace />;
  }
  if (clinicalOnly && profile?.role !== 'ADMIN' && profile?.role !== 'DOCTOR') {
    return <Navigate to="/dashboard" replace />;
  }
  return <>{children}</>;
}

function AuthenticatedWorkspace() {
  const queryClient = useQueryClient();
  const { storageUsage, refreshProfile } = useAuth();

  const [searchQuery, setSearchQuery] = useState('');
  const [uploadTasks, setUploadTasks] = useState<InternalUploadState[]>([]);
  const [previewFile, setPreviewFile] = useState<SharedFileItem | null>(null);
  const [transferNotice, setTransferNotice] = useState<string | null>(null);

  const filePickerRef = useRef<HTMLInputElement | null>(null);
  const abortControllersRef = useRef<Map<string, AbortController>>(new Map());

  function updateTask(localId: string, patch: Partial<InternalUploadState>) {
    setUploadTasks((prev) =>
      prev.map((item) => (item.localId === localId ? { ...item, ...patch } : item)),
    );
  }

  async function executeUploadTask(task: InternalUploadState) {
    if (storageUsage?.quotaReached) {
      updateTask(task.localId, {
        status: 'failed',
        errorMessage: 'Storage quota reached. No new uploads are permitted.',
      });
      return;
    }

    if (storageUsage && task.file.size > storageUsage.maxFileSizeBytes) {
      updateTask(task.localId, {
        status: 'failed',
        errorMessage: 'File exceeds maximum permitted individual file size.',
      });
      return;
    }

    const controller = new AbortController();
    abortControllersRef.current.set(task.localId, controller);

    try {
      await runDirectResumableUpload({
        file: task.file,
        idempotencyKey: task.idempotencyKey,
        ...(task.session ? { existingSession: task.session } : {}),
        signal: controller.signal,
        callbacks: {
          onSessionCreated: (session) => {
            updateTask(task.localId, { session });
          },
          onStatus: (status, errorMessage) => {
            updateTask(task.localId, {
              status,
              ...(errorMessage ? { errorMessage } : {}),
            });
          },
          onProgress: (progress) => {
            updateTask(task.localId, { progress });
          },
        },
      });

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['files'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
        queryClient.invalidateQueries({ queryKey: ['activity'] }),
        refreshProfile(),
      ]);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        updateTask(task.localId, { status: 'cancelled' });
      } else {
        updateTask(task.localId, {
          status: 'failed',
          errorMessage: err instanceof Error ? err.message : 'Upload failed.',
        });
      }
    } finally {
      abortControllersRef.current.delete(task.localId);
    }
  }

  function handleFilesSelected(files: File[]) {
    const newTasks: InternalUploadState[] = files.map((file) => ({
      localId: `${file.name}-${file.size}-${crypto.randomUUID()}`,
      idempotencyKey: crypto.randomUUID(),
      file,
      progress: 0,
      status: 'queued',
    }));
    setUploadTasks((prev) => [...newTasks, ...prev]);

    for (const task of newTasks) {
      void executeUploadTask(task);
    }
  }

  function handleRetryUpload(localId: string) {
    const target = uploadTasks.find((t) => t.localId === localId);
    if (!target) return;
    updateTask(localId, { status: 'queued', errorMessage: '' });
    void executeUploadTask({ ...target, status: 'queued' });
  }

  async function handleCancelUpload(localId: string) {
    const controller = abortControllersRef.current.get(localId);
    controller?.abort();
    const target = uploadTasks.find((t) => t.localId === localId);
    updateTask(localId, { status: 'cancelled' });
    if (target?.session?.uploadSessionId) {
      await cancelUploadSession(target.session.uploadSessionId).catch(() => undefined);
    }
  }

  async function handleDownloadFile(file: SharedFileItem) {
    setTransferNotice(`Preparing secure download for ${file.originalFileName}...`);
    try {
      await downloadSharedFile(file, (pct) => {
        if (pct < 100) {
          setTransferNotice(`Downloading ${file.originalFileName}: ${pct}%`);
        } else {
          setTransferNotice(`Downloaded ${file.originalFileName}`);
          setTimeout(() => setTransferNotice(null), 3000);
        }
      });
      void queryClient.invalidateQueries({ queryKey: ['activity'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    } catch (err) {
      setTransferNotice(
        err instanceof Error ? `Download failed: ${err.message}` : 'Download failed.',
      );
    }
  }

  return (
    <AppShell
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      onOpenUpload={() => filePickerRef.current?.click()}
    >
      <input
        ref={filePickerRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            handleFilesSelected(Array.from(e.target.files));
            e.target.value = '';
          }
        }}
      />

      {transferNotice ? (
        <div className="mb-4 flex items-center justify-between rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-medium text-blue-900 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-200">
          <span>{transferNotice}</span>
          <button
            type="button"
            onClick={() => setTransferNotice(null)}
            className="text-blue-600 hover:underline dark:text-blue-300"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {uploadTasks.length > 0 ? (
        <div className="mb-6">
          <UploadQueueDrawer
            tasks={uploadTasks}
            onRetry={handleRetryUpload}
            onCancel={(id) => void handleCancelUpload(id)}
            onDismissCompleted={() =>
              setUploadTasks((prev) =>
                prev.filter((t) => t.status !== 'completed' && t.status !== 'cancelled'),
              )
            }
          />
        </div>
      ) : null}

      <Routes>
        <Route
          path="/dashboard"
          element={
            <DashboardPage
              onFilesSelected={handleFilesSelected}
              onPreviewFile={setPreviewFile}
              onDownloadFile={(f) => void handleDownloadFile(f)}
            />
          }
        />
        <Route
          path="/files"
          element={
            <FilesPage
              title="All Shared Files"
              searchQuery={searchQuery}
              onPreviewFile={setPreviewFile}
              onDownloadFile={(f) => void handleDownloadFile(f)}
            />
          }
        />
        <Route
          path="/photos"
          element={
            <FilesPage
              title="Photos"
              category="photo"
              searchQuery={searchQuery}
              onPreviewFile={setPreviewFile}
              onDownloadFile={(f) => void handleDownloadFile(f)}
            />
          }
        />
        <Route
          path="/videos"
          element={
            <FilesPage
              title="Videos"
              category="video"
              searchQuery={searchQuery}
              onPreviewFile={setPreviewFile}
              onDownloadFile={(f) => void handleDownloadFile(f)}
            />
          }
        />
        <Route
          path="/documents"
          element={
            <FilesPage
              title="Documents"
              category="document"
              searchQuery={searchQuery}
              onPreviewFile={setPreviewFile}
              onDownloadFile={(f) => void handleDownloadFile(f)}
            />
          }
        />
        <Route
          path="/archives"
          element={
            <FilesPage
              title="Archives"
              category="archive"
              searchQuery={searchQuery}
              onPreviewFile={setPreviewFile}
              onDownloadFile={(f) => void handleDownloadFile(f)}
            />
          }
        />
        <Route
          path="/my-uploads"
          element={
            <FilesPage
              title="My Uploads"
              mineOnly
              searchQuery={searchQuery}
              onPreviewFile={setPreviewFile}
              onDownloadFile={(f) => void handleDownloadFile(f)}
            />
          }
        />
        <Route
          path="/recent"
          element={
            <FilesPage
              title="Recent Uploads"
              recentOnly
              searchQuery={searchQuery}
              onPreviewFile={setPreviewFile}
              onDownloadFile={(f) => void handleDownloadFile(f)}
            />
          }
        />
        <Route
          path="/downloads"
          element={
            <FilesPage
              title="Downloads"
              downloadsView
              searchQuery={searchQuery}
              onPreviewFile={setPreviewFile}
              onDownloadFile={(f) => void handleDownloadFile(f)}
            />
          }
        />
        <Route path="/members" element={<MembersPage />} />
        <Route path="/activity" element={<ActivityPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route
          path="/patients"
          element={
            <ProtectedRoute clinicalOnly>
              <PatientsPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/patients/:id"
          element={
            <ProtectedRoute clinicalOnly>
              <PatientDetailPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin"
          element={
            <ProtectedRoute adminOnly>
              <AdminPage />
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>

      <FilePreviewModal
        file={previewFile}
        onClose={() => setPreviewFile(null)}
        onDownload={(f) => void handleDownloadFile(f)}
      />
    </AppShell>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route
              path="/*"
              element={
                <ProtectedRoute>
                  <AuthenticatedWorkspace />
                </ProtectedRoute>
              }
            />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ThemeProvider>
  );
}

export default App;
