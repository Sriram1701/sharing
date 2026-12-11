import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  Calendar,
  Camera,
  Columns2,
  Download,
  Eye,
  FileText,
  ShieldCheck,
  Stethoscope,
  Trash2,
  UploadCloud,
  User,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ConfirmDialog,
  EmptyState,
  ErrorBanner,
  PageSkeleton,
} from '@/components/Common/StateViews';
import { PatientMediaIntakeWizard } from '@/components/Patients/PatientMediaIntakeWizard';
import { PatientMediaPreviewModal } from '@/components/Patients/PatientMediaPreviewModal';
import { SignedMediaThumbnail } from '@/components/Patients/SignedMediaThumbnail';
import { useAuth } from '@/context/AuthContext';
import { apiRequest } from '@/lib/api';
import { formatBytes, formatDateTime } from '@/lib/format';
import { downloadPatientMedia } from '@/lib/transfers';
import type { PatientDetailItem, PatientMediaItem } from '@/types/domain';

export function PatientDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { profile } = useAuth();
  const queryClient = useQueryClient();

  const [mediaFilter, setMediaFilter] = useState<'all' | 'photo' | 'video'>('all');
  const [diseaseFilter, setDiseaseFilter] = useState('');
  const [stageFilter, setStageFilter] = useState('');
  const [visitDateFilter, setVisitDateFilter] = useState('');

  const [compareMode, setCompareMode] = useState(false);
  const [compareVisitA, setCompareVisitA] = useState('');
  const [compareVisitB, setCompareVisitB] = useState('');

  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardAction, setWizardAction] = useState<'menu' | 'camera' | 'upload'>('menu');
  const [previewMedia, setPreviewMedia] = useState<PatientMediaItem | null>(null);
  const [mediaToDelete, setMediaToDelete] = useState<PatientMediaItem | null>(null);
  const [downloadNotice, setDownloadNotice] = useState<string | null>(null);

  const detailQuery = useQuery({
    queryKey: ['patient-detail', id],
    enabled: Boolean(id),
    queryFn: () => apiRequest<{ patient: PatientDetailItem }>(`/api/patients/${id}`),
  });

  const deleteMediaMutation = useMutation({
    mutationFn: (mediaId: string) =>
      apiRequest(`/api/patients/media/${mediaId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setMediaToDelete(null);
      void queryClient.invalidateQueries({ queryKey: ['patient-detail', id] });
      void queryClient.invalidateQueries({ queryKey: ['patients'] });
      void queryClient.invalidateQueries({ queryKey: ['patients-summary'] });
    },
  });

  if (detailQuery.isLoading) return <PageSkeleton rows={3} />;
  if (detailQuery.error) {
    return (
      <ErrorBanner
        message={
          detailQuery.error instanceof Error
            ? detailQuery.error.message
            : 'Unable to load patient details'
        }
        onRetry={() => void detailQuery.refetch()}
      />
    );
  }

  const patient = detailQuery.data?.patient;
  if (!patient) return null;

  const filteredVisits = patient.visits
    .filter((v) => {
      if (
        diseaseFilter.trim() &&
        !v.diseaseName.toLowerCase().includes(diseaseFilter.trim().toLowerCase())
      ) {
        return false;
      }
      if (
        stageFilter.trim() &&
        !v.diseaseStage.toLowerCase().includes(stageFilter.trim().toLowerCase())
      ) {
        return false;
      }
      if (visitDateFilter) {
        const visitDay = new Date(v.visitDate).toISOString().slice(0, 10);
        if (visitDay !== visitDateFilter) return false;
      }
      return true;
    })
    .map((v) => ({
      ...v,
      filteredMedia: v.media.filter((m) => mediaFilter === 'all' || m.mediaType === mediaFilter),
    }))
    .slice()
    .reverse(); // Show newest visits first while preserving Visit 01, 02, 03 numbering

  const visitA = patient.visits.find((v) => v.id === compareVisitA) ?? patient.visits[0];
  const visitB =
    patient.visits.find((v) => v.id === compareVisitB) ??
    patient.visits[patient.visits.length - 1];

  async function handleDownload(media: PatientMediaItem) {
    setDownloadNotice(`Downloading ${media.originalFilename}...`);
    try {
      await downloadPatientMedia(media);
      setDownloadNotice(`Downloaded ${media.originalFilename}`);
      setTimeout(() => setDownloadNotice(null), 3000);
    } catch (err) {
      setDownloadNotice(
        err instanceof Error ? `Download failed: ${err.message}` : 'Download failed.',
      );
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <Link
          to="/patients"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Patient Records
        </Link>
        {patient.visits.length >= 2 ? (
          <button
            type="button"
            onClick={() => setCompareMode((c) => !c)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold ${
              compareMode
                ? 'border-teal-600 bg-teal-600 text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
            }`}
          >
            <Columns2 className="h-4 w-4" />
            {compareMode ? 'Exit Compare View' : 'Compare Visits Side-by-Side'}
          </button>
        ) : null}
      </div>

      {downloadNotice ? (
        <div className="rounded-xl bg-blue-50 px-4 py-2.5 text-xs font-medium text-blue-900 dark:bg-blue-950/60 dark:text-blue-200">
          {downloadNotice}
        </div>
      ) : null}

      {/* Patient Header Card */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
                {patient.patientName}
              </h1>
              <span className="rounded-lg bg-teal-50 px-2.5 py-1 font-mono text-xs font-bold text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                {patient.patientReferenceId}
              </span>
              {patient.consentRecorded ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                  <ShieldCheck className="h-3.5 w-3.5" /> Consent Recorded
                </span>
              ) : null}
            </div>
            {patient.referenceInfo ? (
              <p className="text-xs text-slate-500">{patient.referenceInfo}</p>
            ) : null}
            <p className="text-xs text-slate-500">
              {patient.totalVisits} visit(s) • {patient.totalPhotos} photo(s) •{' '}
              {patient.totalVideos} video(s)
              {patient.latestDiseaseName
                ? ` • Latest: ${patient.latestDiseaseName} (${patient.latestDiseaseStage})`
                : ''}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => {
                setWizardAction('camera');
                setWizardOpen(true);
              }}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700"
            >
              <Camera className="h-4 w-4" />
              New Visit (Camera)
            </button>
            <button
              type="button"
              onClick={() => {
                setWizardAction('upload');
                setWizardOpen(true);
              }}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700"
            >
              <UploadCloud className="h-4 w-4" />
              New Visit (Upload)
            </button>
          </div>
        </div>
      </section>

      {/* Side-by-Side Visit Comparison */}
      {compareMode && visitA && visitB ? (
        <section className="rounded-2xl border border-teal-200 bg-white p-5 shadow-xs dark:border-teal-900 dark:bg-slate-900">
          <h2 className="mb-4 text-base font-bold">Side-by-Side Visit Comparison</h2>
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {[
              { label: 'Left Visit', visit: visitA, setId: setCompareVisitA },
              { label: 'Right Visit', visit: visitB, setId: setCompareVisitB },
            ].map((slot, idx) => (
              <div
                key={idx}
                className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/50"
              >
                <select
                  value={slot.visit.id}
                  onChange={(e) => slot.setId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900"
                >
                  {patient.visits.map((v) => (
                    <option key={v.id} value={v.id}>
                      Visit {String(v.visitNumber).padStart(2, '0')} — {v.diseaseName} (
                      {v.diseaseStage}) • {formatDateTime(v.visitDate).date}
                    </option>
                  ))}
                </select>
                <div className="text-xs">
                  <div className="font-semibold">
                    {slot.visit.diseaseName} •{' '}
                    <span className="text-teal-700 dark:text-teal-300">
                      {slot.visit.diseaseStage}
                    </span>
                  </div>
                  {slot.visit.medicalNotes ? (
                    <p className="mt-1 text-slate-600 dark:text-slate-300">
                      {slot.visit.medicalNotes}
                    </p>
                  ) : null}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {slot.visit.media.map((m) => (
                    <SignedMediaThumbnail
                      key={m.id}
                      media={m}
                      onClick={() => setPreviewMedia(m)}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Filter Bar */}
      <section className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex rounded-xl bg-slate-100 p-1 text-xs dark:bg-slate-800">
          {(['all', 'photo', 'video'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setMediaFilter(tab)}
              className={`rounded-lg px-3 py-1.5 font-semibold capitalize ${
                mediaFilter === tab
                  ? 'bg-white text-blue-700 shadow-xs dark:bg-slate-900 dark:text-blue-300'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {tab === 'all' ? 'All Media' : `${tab}s`}
            </button>
          ))}
        </div>

        <input
          type="date"
          value={visitDateFilter}
          onChange={(e) => setVisitDateFilter(e.target.value)}
          aria-label="Filter by visit date"
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
        />
        <input
          type="text"
          value={diseaseFilter}
          onChange={(e) => setDiseaseFilter(e.target.value)}
          placeholder="Filter disease..."
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
        />
        <input
          type="text"
          value={stageFilter}
          onChange={(e) => setStageFilter(e.target.value)}
          placeholder="Filter stage..."
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
        />
      </section>

      {/* Visit History Vertical Timeline */}
      {filteredVisits.length === 0 ? (
        <EmptyState
          icon={<Stethoscope className="h-6 w-6 text-teal-600" />}
          title="No visits match these filters"
          description="Add a new visit with clinical photos or videos, or clear active visit filters."
        />
      ) : (
        <div className="relative space-y-6 before:absolute before:top-4 before:bottom-4 before:left-5 before:hidden before:w-0.5 before:bg-slate-200 md:before:block dark:before:bg-slate-800">
          {filteredVisits.map((visit) => {
            const { date, time } = formatDateTime(visit.visitDate);
            return (
              <article
                key={visit.id}
                className="relative rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs md:ml-12 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="absolute top-6 -left-12 hidden h-10 w-10 items-center justify-center rounded-full border-4 border-[#F4F7FB] bg-teal-600 text-xs font-bold text-white md:flex dark:border-slate-950">
                  V{String(visit.visitNumber).padStart(2, '0')}
                </div>

                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-blue-50 px-2 py-0.5 text-xs font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                        Visit {String(visit.visitNumber).padStart(2, '0')}
                      </span>
                      <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                        {visit.diseaseName}
                      </h3>
                      <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                        {visit.diseaseStage}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5" /> {date} {time}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <User className="h-3.5 w-3.5" /> {visit.doctorName}
                      </span>
                    </div>
                  </div>
                </div>

                {visit.medicalNotes ? (
                  <div className="mt-3 flex items-start gap-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
                    <FileText className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" />
                    <p className="whitespace-pre-wrap">{visit.medicalNotes}</p>
                  </div>
                ) : null}

                {visit.filteredMedia.length === 0 ? (
                  <p className="mt-4 text-xs text-slate-400">
                    No {mediaFilter === 'all' ? 'media' : `${mediaFilter}s`} attached to this visit.
                  </p>
                ) : (
                  <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {visit.filteredMedia.map((media) => {
                      const canDelete =
                        profile?.role === 'ADMIN' || profile?.id === media.uploadedBy;
                      const mDate = formatDateTime(media.uploadedAt);
                      return (
                        <div
                          key={media.id}
                          className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-800/50"
                        >
                          <SignedMediaThumbnail
                            media={media}
                            onClick={() => setPreviewMedia(media)}
                          />
                          <div className="mt-2 px-1">
                            <p className="truncate text-xs font-semibold">
                              {media.originalFilename}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              {formatBytes(media.fileSizeBytes)} • {media.uploaderName}
                            </p>
                            <p className="text-[10px] text-slate-400">
                              {mDate.date} {mDate.time}
                            </p>
                          </div>
                          <div className="mt-2 flex items-center justify-between border-t border-slate-200/70 pt-2 dark:border-slate-700">
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                onClick={() => setPreviewMedia(media)}
                                className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1 text-xs font-medium text-slate-700 shadow-2xs hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-200"
                              >
                                <Eye className="h-3.5 w-3.5" /> Preview
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDownload(media)}
                                className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-teal-700"
                              >
                                <Download className="h-3.5 w-3.5" />
                              </button>
                            </div>
                            {canDelete ? (
                              <button
                                type="button"
                                onClick={() => setMediaToDelete(media)}
                                className="rounded-lg p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50"
                                aria-label={`Delete ${media.originalFilename}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      <PatientMediaIntakeWizard
        open={wizardOpen}
        initialPatient={patient}
        initialAction={wizardAction}
        onClose={() => setWizardOpen(false)}
        onCompleted={() => {
          setWizardOpen(false);
          void detailQuery.refetch();
        }}
      />

      <PatientMediaPreviewModal
        media={previewMedia}
        onClose={() => setPreviewMedia(null)}
        onDownload={(m) => void handleDownload(m)}
      />

      <ConfirmDialog
        open={Boolean(mediaToDelete)}
        title="Remove patient media item?"
        message={
          mediaToDelete
            ? `"${mediaToDelete.originalFilename}" will be deleted from private cloud storage. Visit history and notes remain intact.`
            : ''
        }
        confirmLabel="Remove Media"
        destructive
        busy={deleteMediaMutation.isPending}
        onCancel={() => setMediaToDelete(null)}
        onConfirm={() => {
          if (mediaToDelete) deleteMediaMutation.mutate(mediaToDelete.id);
        }}
      />
    </div>
  );
}
