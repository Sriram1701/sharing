import {
  AlertCircle,
  Download,
  Loader2,
  Maximize2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatBytes, formatDateTime } from '@/lib/format';
import { getPatientMediaSignedUrl } from '@/lib/transfers';
import type { PatientMediaItem } from '@/types/domain';

export function PatientMediaPreviewModal({
  media,
  onClose,
  onDownload,
}: {
  media: PatientMediaItem | null;
  onClose: () => void;
  onDownload: (media: PatientMediaItem) => void;
}) {
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!media) {
      setSignedUrl(null);
      setError(null);
      setZoom(1);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setZoom(1);

    getPatientMediaSignedUrl(media.id, 'inline')
      .then((res) => {
        if (!cancelled) setSignedUrl(res.url);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to load preview.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [media]);

  if (!media) return null;

  const { date, time } = formatDateTime(media.uploadedAt);

  function toggleFullscreen() {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void el.requestFullscreen?.();
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-2 backdrop-blur-xs sm:p-6"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-bold">{media.originalFilename}</h2>
            <p className="text-xs text-slate-500">
              {formatBytes(media.fileSizeBytes)} • Captured/Uploaded by {media.uploaderName} •{' '}
              {date} {time}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {media.mediaType === 'photo' ? (
              <>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                  className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-100 dark:border-slate-700"
                  aria-label="Zoom out"
                >
                  <ZoomOut className="h-4 w-4" />
                </button>
                <span className="px-1 text-xs font-medium">{Math.round(zoom * 100)}%</span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                  className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-100 dark:border-slate-700"
                  aria-label="Zoom in"
                >
                  <ZoomIn className="h-4 w-4" />
                </button>
              </>
            ) : null}

            {signedUrl ? (
              <button
                type="button"
                onClick={toggleFullscreen}
                className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-100 dark:border-slate-700"
                aria-label="Full screen"
              >
                <Maximize2 className="h-4 w-4" />
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => onDownload(media)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
            >
              <Download className="h-3.5 w-3.5" /> Download
            </button>

            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div
          ref={containerRef}
          className="flex min-h-[340px] flex-1 items-center justify-center overflow-auto bg-slate-100 p-4 dark:bg-slate-950"
        >
          {loading ? (
            <div className="flex flex-col items-center gap-2 text-sm text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin text-teal-600" />
              Fetching confidential signed media URL...
            </div>
          ) : error ? (
            <div className="flex items-center gap-2 text-sm text-red-600">
              <AlertCircle className="h-5 w-5" />
              {error}
            </div>
          ) : signedUrl && media.mediaType === 'photo' ? (
            <img
              src={signedUrl}
              alt={media.originalFilename}
              style={{ transform: `scale(${zoom})` }}
              className="max-h-[76vh] max-w-full rounded-lg object-contain transition-transform"
            />
          ) : signedUrl ? (
            <video
              src={signedUrl}
              controls
              playsInline
              preload="metadata"
              className="max-h-[76vh] w-full rounded-xl bg-black"
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
