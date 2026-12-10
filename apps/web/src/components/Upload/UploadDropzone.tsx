import { AlertCircle, CheckCircle2, FileUp, Loader2, RotateCcw, UploadCloud, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { formatBytes } from '@/lib/format';

export interface UploadTaskItem {
  localId: string;
  file: File;
  progress: number;
  status: 'queued' | 'initiating' | 'uploading' | 'completing' | 'completed' | 'failed' | 'cancelled';
  errorMessage?: string;
}

export function UploadDropzone({
  disabled = false,
  quotaReached = false,
  onFilesSelected,
}: {
  disabled?: boolean;
  quotaReached?: boolean;
  onFilesSelected: (files: File[]) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const isLocked = disabled || quotaReached;

  function handleFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0 || isLocked) return;
    onFilesSelected(Array.from(fileList));
    if (inputRef.current) inputRef.current.value = '';
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!isLocked) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        handleFiles(e.dataTransfer.files);
      }}
      className={`rounded-2xl border-2 border-dashed p-6 text-center transition-colors ${
        isLocked
          ? 'cursor-not-allowed border-slate-300 bg-slate-100/70 opacity-75 dark:border-slate-700 dark:bg-slate-900/40'
          : dragging
            ? 'border-blue-500 bg-blue-50/80 dark:border-blue-400 dark:bg-blue-950/40'
            : 'border-slate-300 bg-white/80 hover:border-blue-400 dark:border-slate-700 dark:bg-slate-900/70'
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        multiple
        disabled={isLocked}
        onChange={(e) => handleFiles(e.target.files)}
        className="hidden"
        aria-label="Choose files to upload"
      />
      <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-blue-100 text-blue-600 dark:bg-blue-950 dark:text-blue-400">
        <UploadCloud className="h-6 w-6" />
      </div>
      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
        {quotaReached
          ? 'Storage quota reached — new uploads are paused'
          : 'Drag & Drop files here or click to upload'}
      </p>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        Supports Images, Videos, Documents & Archives • Direct resumable cloud transfer
      </p>
      <button
        type="button"
        disabled={isLocked}
        onClick={() => inputRef.current?.click()}
        className="mt-4 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <FileUp className="h-4 w-4" />
        Choose Files
      </button>
    </div>
  );
}

export function UploadQueueDrawer({
  tasks,
  onRetry,
  onCancel,
  onDismissCompleted,
}: {
  tasks: UploadTaskItem[];
  onRetry: (localId: string) => void;
  onCancel: (localId: string) => void;
  onDismissCompleted: () => void;
}) {
  if (tasks.length === 0) return null;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Upload Queue ({tasks.length})
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Keep this tab open while foreground uploads transfer directly to Google Cloud Storage.
          </p>
        </div>
        {tasks.some((t) => t.status === 'completed' || t.status === 'cancelled') ? (
          <button
            type="button"
            onClick={onDismissCompleted}
            className="text-xs font-medium text-blue-600 hover:underline dark:text-blue-400"
          >
            Clear finished
          </button>
        ) : null}
      </div>

      <div className="space-y-2.5">
        {tasks.map((task) => (
          <div
            key={task.localId}
            className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/60"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                  {task.file.name}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {formatBytes(task.file.size)} • {task.status} ({task.progress}%)
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {task.status === 'completed' ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                ) : task.status === 'failed' ? (
                  <button
                    type="button"
                    onClick={() => onRetry(task.localId)}
                    className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Retry
                  </button>
                ) : task.status === 'uploading' || task.status === 'initiating' || task.status === 'queued' ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                    <button
                      type="button"
                      onClick={() => onCancel(task.localId)}
                      aria-label={`Cancel ${task.file.name}`}
                      className="rounded-lg p-1 text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </>
                ) : null}
              </div>
            </div>

            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
              <div
                className={`h-full transition-all ${
                  task.status === 'failed'
                    ? 'bg-red-500'
                    : task.status === 'completed'
                      ? 'bg-emerald-500'
                      : 'bg-blue-600'
                }`}
                style={{ width: `${task.progress}%` }}
              />
            </div>

            {task.errorMessage ? (
              <p className="mt-1.5 flex items-center gap-1 text-xs text-red-600 dark:text-red-400">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                {task.errorMessage}
              </p>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
