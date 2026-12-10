import {
  AlertCircle,
  Download,
  FileText,
  Loader2,
  Maximize2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatBytes, formatDateTime } from '@/lib/format';
import { getSignedFileUrl } from '@/lib/transfers';
import type { SharedFileItem } from '@/types/domain';

export function FilePreviewModal({
  file,
  onClose,
  onDownload,
}: {
  file: SharedFileItem | null;
  onClose: () => void;
  onDownload: (file: SharedFileItem) => void;
}) {
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [textPreview, setTextPreview] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const mediaContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!file) {
      setSignedUrl(null);
      setTextPreview(null);
      setError(null);
      setZoom(1);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setTextPreview(null);
    setZoom(1);

    getSignedFileUrl(file.id, 'inline')
      .then(async (res) => {
        if (cancelled) return;
        setSignedUrl(res.url);
        if (file.fileExtension === 'txt' || file.fileExtension === 'csv') {
          if (file.fileSizeBytes <= 2 * 1024 * 1024) {
            const textRes = await fetch(res.url);
            if (!cancelled && textRes.ok) {
              setTextPreview(await textRes.text());
            }
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load preview.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [file]);

  if (!file) return null;

  const { date, time } = formatDateTime(file.createdAt);
  const isImage = file.category === 'photo';
  const isVideo = file.category === 'video';
  const isPdf = file.fileExtension === 'pdf';
  const isText = file.fileExtension === 'txt' || file.fileExtension === 'csv';

  function toggleFullscreen() {
    const el = mediaContainerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void el.requestFullscreen?.();
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3 backdrop-blur-xs sm:p-6"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
              {file.originalFileName}
            </h2>
            <p className="text-xs text-slate-500">
              {formatBytes(file.fileSizeBytes)} • Uploaded by {file.uploaderName} • {date} {time}
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            {isImage ? (
              <>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                  className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                  aria-label="Zoom out"
                >
                  <ZoomOut className="h-4 w-4" />
                </button>
                <span className="px-1 text-xs font-medium">{Math.round(zoom * 100)}%</span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                  className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                  aria-label="Zoom in"
                >
                  <ZoomIn className="h-4 w-4" />
                </button>
              </>
            ) : null}

            {(isImage || isVideo) && signedUrl ? (
              <button
                type="button"
                onClick={toggleFullscreen}
                className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                aria-label="Full screen"
              >
                <Maximize2 className="h-4 w-4" />
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => onDownload(file)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
            >
              <Download className="h-3.5 w-3.5" />
              Download
            </button>

            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Close preview"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Preview Stage */}
        <div
          ref={mediaContainerRef}
          className="flex min-h-[320px] flex-1 items-center justify-center overflow-auto bg-slate-100 p-4 dark:bg-slate-950"
        >
          {loading ? (
            <div className="flex flex-col items-center gap-2 text-sm text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
              Authorizing temporary cloud preview...
            </div>
          ) : error ? (
            <div className="flex max-w-md flex-col items-center gap-2 text-center text-sm text-red-600">
              <AlertCircle className="h-7 w-7" />
              <p>{error}</p>
            </div>
          ) : signedUrl && isImage ? (
            <img
              src={signedUrl}
              alt={file.originalFileName}
              style={{ transform: `scale(${zoom})` }}
              className="max-h-[74vh] max-w-full rounded-lg object-contain transition-transform"
            />
          ) : signedUrl && isVideo ? (
            <video
              src={signedUrl}
              controls
              playsInline
              preload="metadata"
              className="max-h-[74vh] w-full rounded-xl bg-black"
            />
          ) : signedUrl && isPdf ? (
            <iframe
              src={signedUrl}
              title={file.originalFileName}
              className="h-[74vh] w-full rounded-xl border border-slate-200 bg-white dark:border-slate-800"
            />
          ) : isText && textPreview !== null ? (
            <pre className="max-h-[72vh] w-full overflow-auto rounded-xl bg-white p-4 text-xs text-slate-800 dark:bg-slate-900 dark:text-slate-200">
              {textPreview}
            </pre>
          ) : (
            <div className="flex max-w-md flex-col items-center gap-3 rounded-2xl bg-white p-8 text-center shadow-sm dark:bg-slate-900">
              <FileText className="h-10 w-10 text-blue-600" />
              <div>
                <p className="text-sm font-semibold">{file.originalFileName}</p>
                <p className="mt-1 text-xs text-slate-500">
                  Direct browser preview is not supported for <code>.{file.fileExtension}</code>.
                  Download the original file to open it locally.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onDownload(file)}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
              >
                <Download className="h-4 w-4" />
                Download Original ({formatBytes(file.fileSizeBytes)})
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
