import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  FolderPlus,
  Loader2,
  RotateCcw,
  Search,
  Trash2,
  UploadCloud,
  UserCheck,
  Video,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  CameraCaptureModal,
  type CapturedMediaItem,
} from '@/components/Patients/CameraCaptureModal';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/lib/api';
import { formatBytes, formatDateTime } from '@/lib/format';
import { runDirectResumableUpload } from '@/lib/transfers';
import type { PaginatedResponse, PatientSummaryItem } from '@/types/domain';

const DISEASE_STAGE_OPTIONS = [
  'Initial Consultation',
  'Mild',
  'Moderate',
  'Severe',
  'Pre-Treatment',
  'Post-Treatment',
  'Follow-Up',
  'Improving',
  'Resolved',
] as const;

const ACCEPTED_MEDIA_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'webp',
  'mp4',
  'mov',
  'avi',
  'mkv',
  'webm',
]);

interface UploadItemState extends CapturedMediaItem {
  idempotencyKey: string;
  progress: number;
  uploadState: 'pending' | 'uploading' | 'done' | 'error';
  errorMessage?: string;
}

function generateDefaultPatientId(): string {
  const yr = new Date().getFullYear();
  const rnd = Math.floor(1000 + Math.random() * 9000);
  return `PT-${yr}-${rnd}`;
}

function toDatetimeLocalValue(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function PatientMediaIntakeWizard({
  open,
  initialPatient,
  initialAction = 'menu',
  onClose,
  onCompleted,
}: {
  open: boolean;
  initialPatient?: PatientSummaryItem | null;
  initialAction?: 'menu' | 'camera' | 'upload';
  onClose: () => void;
  onCompleted: (patientId: string) => void;
}) {
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraMode, setCameraMode] = useState<'photo' | 'video'>('photo');

  const [mediaQueue, setMediaQueue] = useState<UploadItemState[]>([]);
  const [mediaWarning, setMediaWarning] = useState<string | null>(null);

  // Step 2: Patient Selection / Creation
  const [patientMode, setPatientMode] = useState<'existing' | 'new'>('existing');
  const [patientSearch, setPatientSearch] = useState('');
  const [selectedPatient, setSelectedPatient] = useState<PatientSummaryItem | null>(null);

  const [newPatientName, setNewPatientName] = useState('');
  const [newPatientId, setNewPatientId] = useState(generateDefaultPatientId);
  const [newReferenceInfo, setNewReferenceInfo] = useState('');
  const [consentChecked, setConsentChecked] = useState(true);

  // Step 3: Visit & Medical Details
  const [diseaseName, setDiseaseName] = useState('');
  const [diseaseStage, setDiseaseStage] = useState('Initial Consultation');
  const [visitDateLocal, setVisitDateLocal] = useState(() => toDatetimeLocalValue(new Date()));
  const [medicalNotes, setMedicalNotes] = useState('');

  // Step 4: Save & Upload Progress
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [savedContext, setSavedContext] = useState<{
    patientId: string;
    visitId: string;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setMediaWarning(null);
    setSubmitError(null);
    setSavedContext(null);
    setDiseaseName('');
    setDiseaseStage('Initial Consultation');
    setVisitDateLocal(toDatetimeLocalValue(new Date()));
    setMedicalNotes('');
    if (initialPatient) {
      setSelectedPatient(initialPatient);
      setPatientMode('existing');
    } else {
      setSelectedPatient(null);
      setPatientMode('existing');
    }
    setNewPatientName('');
    setNewPatientId(generateDefaultPatientId());
    setNewReferenceInfo('');
    if (initialAction === 'camera') {
      setCameraMode('photo');
      setCameraOpen(true);
    } else if (initialAction === 'upload') {
      setTimeout(() => fileInputRef.current?.click(), 80);
    }
  }, [open, initialPatient, initialAction]);

  const patientsQuery = useQuery({
    queryKey: ['patients-picker', patientSearch],
    enabled: open && step === 2 && patientMode === 'existing',
    queryFn: () => {
      const qs = new URLSearchParams({ page: '1', pageSize: '20', sort: 'latest_visit' });
      if (patientSearch.trim()) qs.set('search', patientSearch.trim());
      return apiRequest<PaginatedResponse<PatientSummaryItem>>(`/api/patients?${qs.toString()}`);
    },
  });

  if (!open) return null;

  function addFilesFromPicker(files: File[]) {
    setMediaWarning(null);
    const added: UploadItemState[] = [];
    const rejected: string[] = [];

    for (const file of files) {
      const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
      if (!ACCEPTED_MEDIA_EXTENSIONS.has(ext)) {
        rejected.push(file.name);
        continue;
      }
      const isVideo =
        file.type.startsWith('video/') || ['mp4', 'mov', 'avi', 'mkv', 'webm'].includes(ext);
      added.push({
        localId: crypto.randomUUID(),
        idempotencyKey: crypto.randomUUID(),
        file,
        mediaType: isVideo ? 'video' : 'photo',
        previewUrl: isVideo ? '' : URL.createObjectURL(file),
        source: 'upload',
        progress: 0,
        uploadState: 'pending',
      });
    }

    if (rejected.length > 0) {
      setMediaWarning(`Skipped unsupported format(s): ${rejected.join(', ')}`);
    }
    if (added.length > 0) {
      setMediaQueue((prev) => [...prev, ...added]);
    }
  }

  function handleCameraConfirmed(item: CapturedMediaItem) {
    setMediaQueue((prev) => [
      ...prev,
      {
        ...item,
        idempotencyKey: crypto.randomUUID(),
        progress: 0,
        uploadState: 'pending',
      },
    ]);
  }

  function removeQueueItem(localId: string) {
    setMediaQueue((prev) => {
      const target = prev.find((i) => i.localId === localId);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((i) => i.localId !== localId);
    });
  }

  async function uploadSingleItem(
    item: UploadItemState,
    patientId: string,
    visitId: string,
  ): Promise<boolean> {
    setMediaQueue((prev) =>
      prev.map((q) =>
        q.localId === item.localId ? { ...q, uploadState: 'uploading', errorMessage: '' } : q,
      ),
    );

    const controller = new AbortController();
    try {
      const { file: uploadedFile } = await runDirectResumableUpload({
        file: item.file,
        idempotencyKey: item.idempotencyKey,
        scope: 'PATIENT',
        signal: controller.signal,
        callbacks: {
          onStatus: () => undefined,
          onProgress: (pct) => {
            setMediaQueue((prev) =>
              prev.map((q) => (q.localId === item.localId ? { ...q, progress: pct } : q)),
            );
          },
        },
      });

      await apiRequest(`/api/patients/${patientId}/visits/${visitId}/media`, {
        method: 'POST',
        body: JSON.stringify({
          fileId: uploadedFile.id,
          mediaType: item.mediaType,
        }),
      });

      setMediaQueue((prev) =>
        prev.map((q) =>
          q.localId === item.localId ? { ...q, progress: 100, uploadState: 'done' } : q,
        ),
      );
      return true;
    } catch (err) {
      setMediaQueue((prev) =>
        prev.map((q) =>
          q.localId === item.localId
            ? {
                ...q,
                uploadState: 'error',
                errorMessage: err instanceof Error ? err.message : 'Upload failed.',
              }
            : q,
        ),
      );
      return false;
    }
  }

  async function handleSaveVisitAndUpload(e: FormEvent) {
    e.preventDefault();
    if (mediaQueue.length === 0) return;

    setSubmitting(true);
    setSubmitError(null);
    setStep(4);

    try {
      let patientId = selectedPatient?.id;
      if (!patientId) {
        const created = await apiRequest<{ patient: PatientSummaryItem }>('/api/patients', {
          method: 'POST',
          body: JSON.stringify({
            patientName: newPatientName.trim(),
            patientReferenceId: newPatientId.trim(),
            ...(newReferenceInfo.trim() ? { referenceInfo: newReferenceInfo.trim() } : {}),
            consentRecorded: consentChecked,
          }),
        });
        patientId = created.patient.id;
        setSelectedPatient(created.patient);
      }

      const visitRes = await apiRequest<{ visit: { id: string } }>(
        `/api/patients/${patientId}/visits`,
        {
          method: 'POST',
          body: JSON.stringify({
            diseaseName: diseaseName.trim(),
            diseaseStage: diseaseStage.trim(),
            visitDate: new Date(visitDateLocal).toISOString(),
            ...(medicalNotes.trim() ? { medicalNotes: medicalNotes.trim() } : {}),
          }),
        },
      );
      const visitId = visitRes.visit.id;
      setSavedContext({ patientId, visitId });

      let allSucceeded = true;
      for (const item of mediaQueue) {
        const ok = await uploadSingleItem(item, patientId, visitId);
        if (!ok) allSucceeded = false;
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['patients'] }),
        queryClient.invalidateQueries({ queryKey: ['patients-summary'] }),
        queryClient.invalidateQueries({ queryKey: ['patient-detail', patientId] }),
      ]);

      if (allSucceeded) {
        for (const q of mediaQueue) {
          if (q.previewUrl) URL.revokeObjectURL(q.previewUrl);
        }
        setMediaQueue([]);
        onCompleted(patientId);
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to save patient visit.');
      setStep(3);
    } finally {
      setSubmitting(false);
    }
  }

  const activePatientName = selectedPatient?.patientName ?? newPatientName;
  const activePatientRefId = selectedPatient?.patientReferenceId ?? newPatientId;
  const canProceedStep2 =
    patientMode === 'existing'
      ? Boolean(selectedPatient)
      : newPatientName.trim().length > 0 && newPatientId.trim().length > 0 && consentChecked;

  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex max-h-[95vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl dark:bg-slate-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Capture or Upload Patient Media
            </h2>
            <p className="text-xs text-slate-500">
              Step {step} of 4 •{' '}
              {step === 1
                ? 'Capture / Select Media'
                : step === 2
                  ? 'Select or Create Patient Folder'
                  : step === 3
                    ? 'Visit & Medical Details'
                    : 'Uploading to Private Storage'}
            </p>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800"
            aria-label="Close wizard"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/x-msvideo,video/x-matroska,.mkv,.avi,.mov"
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) {
              addFilesFromPicker(Array.from(e.target.files));
              e.target.value = '';
            }
          }}
        />

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {step === 1 ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => {
                    setCameraMode('photo');
                    setCameraOpen(true);
                  }}
                  className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-teal-500/30 bg-teal-50/70 p-6 text-center transition hover:border-teal-600 hover:bg-teal-50 dark:border-teal-800 dark:bg-teal-950/30"
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-600 text-white shadow-sm">
                    <Camera className="h-6 w-6" />
                  </div>
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Capture Using Camera
                  </div>
                  <div className="text-xs text-slate-500">
                    Take patient photo or record consultation video
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-blue-500/30 bg-blue-50/70 p-6 text-center transition hover:border-blue-600 hover:bg-blue-50 dark:border-blue-800 dark:bg-blue-950/30"
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-600 text-white shadow-sm">
                    <UploadCloud className="h-6 w-6" />
                  </div>
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Upload From Device
                  </div>
                  <div className="text-xs text-slate-500">
                    Select multiple JPG, PNG, WEBP, MP4, MOV, AVI, MKV
                  </div>
                </button>
              </div>

              {mediaWarning ? (
                <div className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
                  {mediaWarning}
                </div>
              ) : null}

              {mediaQueue.length > 0 ? (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Selected Media ({mediaQueue.length})
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {mediaQueue.map((item) => (
                      <div
                        key={item.localId}
                        className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-800"
                      >
                        {item.mediaType === 'photo' && item.previewUrl ? (
                          <img
                            src={item.previewUrl}
                            alt={item.file.name}
                            className="aspect-4/3 w-full object-cover"
                          />
                        ) : (
                          <div className="flex aspect-4/3 flex-col items-center justify-center gap-1 p-2 text-center">
                            <Video className="h-7 w-7 text-blue-600" />
                            <span className="line-clamp-1 text-[11px] font-medium">
                              {item.file.name}
                            </span>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => removeQueueItem(item.localId)}
                          className="absolute top-1.5 right-1.5 rounded-full bg-slate-900/80 p-1 text-white hover:bg-red-600"
                          aria-label={`Remove ${item.file.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                        <div className="truncate px-2 py-1 text-[10px] text-slate-500">
                          {formatBytes(item.file.size)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {step === 2 ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setPatientMode('existing')}
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold ${
                    patientMode === 'existing'
                      ? 'bg-white text-blue-700 shadow-xs dark:bg-slate-900 dark:text-blue-300'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <UserCheck className="h-4 w-4" /> Select Existing Patient
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedPatient(null);
                    setPatientMode('new');
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold ${
                    patientMode === 'new'
                      ? 'bg-white text-teal-700 shadow-xs dark:bg-slate-900 dark:text-teal-300'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <FolderPlus className="h-4 w-4" /> Create New Patient
                </button>
              </div>

              {patientMode === 'existing' ? (
                <div className="space-y-3">
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="search"
                      value={patientSearch}
                      onChange={(e) => setPatientSearch(e.target.value)}
                      placeholder="Search by patient name or Patient ID (e.g., PT-2026-...)"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pr-4 pl-10 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>

                  {patientsQuery.isLoading ? (
                    <div className="py-6 text-center text-xs text-slate-500">Loading patients...</div>
                  ) : (patientsQuery.data?.items.length ?? 0) === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500 dark:border-slate-700">
                      No matching patient folder found. Switch to <strong>Create New Patient</strong>{' '}
                      to start a new folder.
                    </div>
                  ) : (
                    <div className="max-h-64 space-y-2 overflow-y-auto">
                      {patientsQuery.data?.items.map((p) => {
                        const isSelected = selectedPatient?.id === p.id;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setSelectedPatient(p)}
                            className={`flex w-full items-center justify-between rounded-xl border p-3 text-left transition ${
                              isSelected
                                ? 'border-teal-600 bg-teal-50/70 dark:border-teal-500 dark:bg-teal-950/40'
                                : 'border-slate-200 hover:border-blue-300 dark:border-slate-800'
                            }`}
                          >
                            <div>
                              <div className="text-sm font-semibold">{p.patientName}</div>
                              <div className="text-xs text-slate-500">
                                ID: <code>{p.patientReferenceId}</code> • {p.totalVisits} visit(s)
                                {p.latestDiseaseName ? ` • ${p.latestDiseaseName}` : ''}
                              </div>
                            </div>
                            {p.latestVisitDate ? (
                              <span className="text-[11px] text-slate-400">
                                {formatDateTime(p.latestVisitDate).date}
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold">Patient Name *</label>
                    <input
                      type="text"
                      required
                      value={newPatientName}
                      onChange={(e) => setNewPatientName(e.target.value)}
                      placeholder="Full patient name"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold">
                      Unique Patient ID * (prevents duplicate-name conflicts)
                    </label>
                    <input
                      type="text"
                      required
                      value={newPatientId}
                      onChange={(e) => setNewPatientId(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-mono dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold">
                      Optional Patient Reference Info
                    </label>
                    <input
                      type="text"
                      value={newReferenceInfo}
                      onChange={(e) => setNewReferenceInfo(e.target.value)}
                      placeholder="e.g., Age 42, Male, Ward / Case Ref"
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <label className="flex items-start gap-2 rounded-xl bg-teal-50/70 p-3 text-xs text-slate-700 dark:bg-teal-950/30 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={consentChecked}
                      onChange={(e) => setConsentChecked(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span>
                      Confirm patient consent has been obtained for confidential clinical photo/video
                      documentation.
                    </span>
                  </label>
                </div>
              )}
            </div>
          ) : null}

          {step === 3 ? (
            <form id="visit-details-form" onSubmit={handleSaveVisitAndUpload} className="space-y-4">
              {submitError ? (
                <div className="flex items-center gap-2 rounded-xl bg-red-50 p-3 text-xs text-red-800 dark:bg-red-950/50 dark:text-red-200">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {submitError}
                </div>
              ) : null}

              <div className="grid grid-cols-1 gap-3 rounded-xl bg-slate-50 p-3 text-xs sm:grid-cols-3 dark:bg-slate-800/70">
                <div>
                  <span className="text-slate-500">Patient Name</span>
                  <div className="font-bold text-slate-900 dark:text-slate-100">
                    {activePatientName}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Patient ID</span>
                  <div className="font-mono font-bold text-teal-700 dark:text-teal-300">
                    {activePatientRefId}
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Doctor / Uploader</span>
                  <div className="font-semibold">{profile?.fullName ?? 'Doctor'}</div>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold">Disease / Condition Name *</label>
                <input
                  type="text"
                  required
                  value={diseaseName}
                  onChange={(e) => setDiseaseName(e.target.value)}
                  placeholder="e.g., Atopic Dermatitis, Post-Op Wound, Diabetic Ulcer"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold">Disease Stage</label>
                  <select
                    value={
                      DISEASE_STAGE_OPTIONS.includes(diseaseStage as (typeof DISEASE_STAGE_OPTIONS)[number])
                        ? diseaseStage
                        : 'CUSTOM'
                    }
                    onChange={(e) => {
                      if (e.target.value !== 'CUSTOM') setDiseaseStage(e.target.value);
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                  >
                    {DISEASE_STAGE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                    <option value="CUSTOM">Custom Stage...</option>
                  </select>
                  <input
                    type="text"
                    required
                    value={diseaseStage}
                    onChange={(e) => setDiseaseStage(e.target.value)}
                    placeholder="Stage details"
                    className="mt-2 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold">Visit Date & Time</label>
                  <input
                    type="datetime-local"
                    value={visitDateLocal}
                    onChange={(e) => setVisitDateLocal(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold">
                  Medical Notes / Observations (optional)
                </label>
                <textarea
                  rows={3}
                  value={medicalNotes}
                  onChange={(e) => setMedicalNotes(e.target.value)}
                  placeholder="Observations, treatment plan, wound measurements..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </form>
          ) : null}

          {step === 4 ? (
            <div className="space-y-3">
              {mediaQueue.map((item) => (
                <div
                  key={item.localId}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-semibold">{item.file.name}</span>
                    {item.uploadState === 'done' ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    ) : item.uploadState === 'error' && savedContext ? (
                      <button
                        type="button"
                        onClick={() =>
                          void uploadSingleItem(item, savedContext.patientId, savedContext.visitId)
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white"
                      >
                        <RotateCcw className="h-3 w-3" /> Retry
                      </button>
                    ) : (
                      <Loader2 className="h-4 w-4 animate-spin text-teal-600" />
                    )}
                  </div>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                    <div
                      className={`h-full transition-all ${
                        item.uploadState === 'error'
                          ? 'bg-red-500'
                          : item.uploadState === 'done'
                            ? 'bg-emerald-500'
                            : 'bg-teal-600'
                      }`}
                      style={{ width: `${item.progress}%` }}
                    />
                  </div>
                  {item.errorMessage ? (
                    <p className="mt-1 text-[11px] text-red-600">{item.errorMessage}</p>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3.5 dark:border-slate-800">
          {step === 1 ? (
            <>
              <span className="text-xs text-slate-500">{mediaQueue.length} item(s) ready</span>
              <button
                type="button"
                disabled={mediaQueue.length === 0}
                onClick={() => setStep(initialPatient ? 3 : 2)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-40"
              >
                Next <ArrowRight className="h-4 w-4" />
              </button>
            </>
          ) : step === 2 ? (
            <>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold dark:border-slate-700"
              >
                <ArrowLeft className="h-4 w-4" /> Back
              </button>
              <button
                type="button"
                disabled={!canProceedStep2}
                onClick={() => setStep(3)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-40"
              >
                Next: Visit Details <ArrowRight className="h-4 w-4" />
              </button>
            </>
          ) : step === 3 ? (
            <>
              <button
                type="button"
                onClick={() => setStep(initialPatient ? 1 : 2)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold dark:border-slate-700"
              >
                <ArrowLeft className="h-4 w-4" /> Back
              </button>
              <button
                type="submit"
                form="visit-details-form"
                disabled={submitting || !diseaseName.trim()}
                className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-40"
              >
                Save Visit & Upload ({mediaQueue.length})
              </button>
            </>
          ) : (
            <>
              <span className="text-xs text-slate-500">
                {submitting ? 'Uploading confidential patient media...' : 'Check status above'}
              </span>
              {savedContext && !submitting ? (
                <button
                  type="button"
                  onClick={() => onCompleted(savedContext.patientId)}
                  className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white"
                >
                  Open Patient Folder
                </button>
              ) : null}
            </>
          )}
        </div>
      </div>

      <CameraCaptureModal
        open={cameraOpen}
        initialMode={cameraMode}
        onClose={() => setCameraOpen(false)}
        onFallbackUpload={() => fileInputRef.current?.click()}
        onMediaConfirmed={handleCameraConfirmed}
      />
    </div>
  );
}
