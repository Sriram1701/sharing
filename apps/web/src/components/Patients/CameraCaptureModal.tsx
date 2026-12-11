import {
  Camera,
  Check,
  FlipHorizontal2,
  Loader2,
  RotateCcw,
  Square,
  UploadCloud,
  Video,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

export interface CapturedMediaItem {
  localId: string;
  file: File;
  mediaType: 'photo' | 'video';
  previewUrl: string;
  source: 'camera' | 'upload';
}

function pickSupportedVideoMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/mp4;codecs=avc1',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

export function CameraCaptureModal({
  open,
  initialMode = 'photo',
  onClose,
  onFallbackUpload,
  onMediaConfirmed,
}: {
  open: boolean;
  initialMode?: 'photo' | 'video';
  onClose: () => void;
  onFallbackUpload: () => void;
  onMediaConfirmed: (item: CapturedMediaItem) => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);

  const [mode, setMode] = useState<'photo' | 'video'>(initialMode);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [initializing, setInitializing] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [previewItem, setPreviewItem] = useState<CapturedMediaItem | null>(null);

  const stopStream = useCallback(() => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // Ignore stop errors on teardown
      }
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setRecording(false);
  }, []);

  const startCamera = useCallback(async () => {
    stopStream();
    setCameraError(null);
    setInitializing(true);

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera API is unavailable in this browser. Use device file upload instead.');
      setInitializing(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: mode === 'video',
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Camera/microphone permission denied or no camera device detected.';
      setCameraError(msg);
    } finally {
      setInitializing(false);
    }
  }, [facingMode, mode, stopStream]);

  useEffect(() => {
    if (!open) {
      stopStream();
      setPreviewItem(null);
      return;
    }
    setMode(initialMode);
  }, [open, initialMode, stopStream]);

  useEffect(() => {
    if (!open || previewItem) return;
    void startCamera();
    return () => {
      stopStream();
    };
  }, [open, previewItem, startCamera, stopStream]);

  if (!open) return null;

  function capturePhoto() {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const ts = new Date().toISOString().replace(/[:.]/g, '-');
        const file = new File([blob], `patient-photo-${ts}.jpg`, { type: 'image/jpeg' });
        const previewUrl = URL.createObjectURL(blob);
        stopStream();
        setPreviewItem({
          localId: crypto.randomUUID(),
          file,
          mediaType: 'photo',
          previewUrl,
          source: 'camera',
        });
      },
      'image/jpeg',
      0.92,
    );
  }

  function startRecording() {
    if (!streamRef.current || typeof MediaRecorder === 'undefined') {
      setCameraError('In-browser video recording is unsupported here. Use device upload instead.');
      return;
    }
    const mimeType = pickSupportedVideoMime();
    chunksRef.current = [];
    const recorder = mimeType
      ? new MediaRecorder(streamRef.current, { mimeType })
      : new MediaRecorder(streamRef.current);

    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
    };

    recorder.onstop = () => {
      const actualMime = recorder.mimeType || mimeType || 'video/webm';
      const ext = actualMime.includes('mp4') ? 'mp4' : 'webm';
      const blob = new Blob(chunksRef.current, { type: actualMime });
      const ts = new Date().toISOString().replace(/[:.]/g, '-');
      const file = new File([blob], `patient-video-${ts}.${ext}`, { type: actualMime });
      const previewUrl = URL.createObjectURL(blob);
      stopStream();
      setPreviewItem({
        localId: crypto.randomUUID(),
        file,
        mediaType: 'video',
        previewUrl,
        source: 'camera',
      });
    };

    recorderRef.current = recorder;
    recorder.start(500);
    setRecording(true);
    setRecordSeconds(0);
    timerRef.current = window.setInterval(() => {
      setRecordSeconds((s) => s + 1);
    }, 1000);
  }

  function stopRecording() {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecording(false);
  }

  function handleRetake() {
    if (previewItem) URL.revokeObjectURL(previewItem.previewUrl);
    setPreviewItem(null);
  }

  function handleConfirm() {
    if (!previewItem) return;
    onMediaConfirmed(previewItem);
    setPreviewItem(null);
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex h-full w-full flex-col overflow-hidden bg-slate-950 text-white sm:h-auto sm:max-h-[92vh] sm:max-w-2xl sm:rounded-3xl sm:border sm:border-slate-800">
        {/* Top Controls */}
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={recording || Boolean(previewItem)}
              onClick={() => setMode('photo')}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                mode === 'photo' ? 'bg-teal-600 text-white' : 'bg-slate-800 text-slate-300'
              }`}
            >
              <Camera className="h-3.5 w-3.5" /> Photo
            </button>
            <button
              type="button"
              disabled={recording || Boolean(previewItem)}
              onClick={() => setMode('video')}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                mode === 'video' ? 'bg-teal-600 text-white' : 'bg-slate-800 text-slate-300'
              }`}
            >
              <Video className="h-3.5 w-3.5" /> Video
            </button>
          </div>

          <div className="flex items-center gap-2">
            {!previewItem && !recording ? (
              <button
                type="button"
                onClick={() => setFacingMode((f) => (f === 'environment' ? 'user' : 'environment'))}
                className="inline-flex items-center gap-1 rounded-full bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700"
              >
                <FlipHorizontal2 className="h-3.5 w-3.5" />
                {facingMode === 'environment' ? 'Rear' : 'Front'}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => {
                if (previewItem) URL.revokeObjectURL(previewItem.previewUrl);
                stopStream();
                onClose();
              }}
              className="rounded-full bg-slate-800 p-2 text-slate-300 hover:bg-slate-700"
              aria-label="Close camera"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Viewfinder or Preview */}
        <div className="relative flex flex-1 items-center justify-center bg-black">
          {previewItem ? (
            previewItem.mediaType === 'photo' ? (
              <img
                src={previewItem.previewUrl}
                alt="Captured patient photo preview"
                className="max-h-[70vh] w-full object-contain"
              />
            ) : (
              <video
                src={previewItem.previewUrl}
                controls
                playsInline
                className="max-h-[70vh] w-full bg-black"
              />
            )
          ) : cameraError ? (
            <div className="max-w-sm space-y-4 p-6 text-center">
              <p className="text-sm text-amber-300">{cameraError}</p>
              <button
                type="button"
                onClick={() => {
                  stopStream();
                  onClose();
                  onFallbackUpload();
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
              >
                <UploadCloud className="h-4 w-4" />
                Upload From Device Instead
              </button>
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                className="max-h-[70vh] w-full object-cover"
              />
              {initializing ? (
                <div className="absolute inset-0 flex items-center justify-center bg-black/60">
                  <Loader2 className="h-8 w-8 animate-spin text-teal-400" />
                </div>
              ) : null}
              {recording ? (
                <div className="absolute top-4 left-4 inline-flex items-center gap-2 rounded-full bg-red-600 px-3 py-1 text-xs font-bold">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
                  REC {Math.floor(recordSeconds / 60)}:{String(recordSeconds % 60).padStart(2, '0')}
                </div>
              ) : null}
            </>
          )}
        </div>

        {/* Bottom Action Bar */}
        <div className="flex items-center justify-center gap-4 border-t border-slate-800 px-4 py-4">
          {previewItem ? (
            <>
              <button
                type="button"
                onClick={handleRetake}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-700 px-5 py-3 text-sm font-semibold text-slate-200 hover:bg-slate-800"
              >
                <RotateCcw className="h-4 w-4" />
                Retake
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-6 py-3 text-sm font-semibold text-white hover:bg-teal-700"
              >
                <Check className="h-4 w-4" />
                Use {previewItem.mediaType === 'photo' ? 'Photo' : 'Video'}
              </button>
            </>
          ) : !cameraError ? (
            mode === 'photo' ? (
              <button
                type="button"
                disabled={initializing}
                onClick={capturePhoto}
                className="flex h-16 w-16 items-center justify-center rounded-full border-4 border-white bg-teal-500 text-white shadow-lg active:scale-95 disabled:opacity-50"
                aria-label="Capture photo"
              >
                <Camera className="h-7 w-7" />
              </button>
            ) : recording ? (
              <button
                type="button"
                onClick={stopRecording}
                className="inline-flex items-center gap-2 rounded-full bg-red-600 px-6 py-3.5 text-sm font-bold text-white shadow-lg"
              >
                <Square className="h-4 w-4 fill-white" />
                Stop Recording
              </button>
            ) : (
              <button
                type="button"
                disabled={initializing}
                onClick={startRecording}
                className="inline-flex items-center gap-2 rounded-full bg-red-600 px-6 py-3.5 text-sm font-bold text-white shadow-lg disabled:opacity-50"
              >
                <Video className="h-4 w-4" />
                Start Recording
              </button>
            )
          ) : null}
        </div>
      </div>
    </div>
  );
}
