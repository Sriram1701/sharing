import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  FolderPlus,
  Image as ImageIcon,
  Search,
  Stethoscope,
  UploadCloud,
  Users,
  Video,
  X,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { EmptyState, ErrorBanner, PageSkeleton } from '@/components/Common/StateViews';
import { PatientMediaIntakeWizard } from '@/components/Patients/PatientMediaIntakeWizard';
import { apiRequest } from '@/lib/api';
import { formatDateTime, formatRelativeTime } from '@/lib/format';
import type {
  PaginatedResponse,
  PatientDashboardSummary,
  PatientSummaryItem,
} from '@/types/domain';

function generatePatientId() {
  return `PT-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
}

export function PatientsPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [diseaseFilter, setDiseaseFilter] = useState('');
  const [sort, setSort] = useState<'latest_visit' | 'newest' | 'name' | 'media'>('latest_visit');
  const [page, setPage] = useState(1);

  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardAction, setWizardAction] = useState<'menu' | 'camera' | 'upload'>('menu');

  const [createOpen, setCreateOpen] = useState(false);
  const [patientName, setPatientName] = useState('');
  const [patientRefId, setPatientRefId] = useState(generatePatientId);
  const [referenceInfo, setReferenceInfo] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);

  const summaryQuery = useQuery({
    queryKey: ['patients-summary'],
    queryFn: () => apiRequest<PatientDashboardSummary>('/api/patients/summary'),
  });

  const qs = new URLSearchParams({
    page: String(page),
    pageSize: '20',
    sort,
  });
  if (search.trim()) qs.set('search', search.trim());
  if (diseaseFilter.trim()) qs.set('disease', diseaseFilter.trim());

  const listQuery = useQuery({
    queryKey: ['patients', { search, diseaseFilter, sort, page }],
    queryFn: () =>
      apiRequest<PaginatedResponse<PatientSummaryItem>>(`/api/patients?${qs.toString()}`),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ patient: PatientSummaryItem }>('/api/patients', {
        method: 'POST',
        body: JSON.stringify({
          patientName: patientName.trim(),
          patientReferenceId: patientRefId.trim(),
          ...(referenceInfo.trim() ? { referenceInfo: referenceInfo.trim() } : {}),
        }),
      }),
    onSuccess: (res) => {
      setCreateOpen(false);
      setPatientName('');
      setPatientRefId(generatePatientId());
      setReferenceInfo('');
      setCreateError(null);
      void queryClient.invalidateQueries({ queryKey: ['patients'] });
      void queryClient.invalidateQueries({ queryKey: ['patients-summary'] });
      navigate(`/patients/${res.patient.id}`);
    },
    onError: (err) => {
      setCreateError(err instanceof Error ? err.message : 'Failed to create patient folder.');
    },
  });

  if (summaryQuery.isLoading || listQuery.isLoading) return <PageSkeleton rows={4} />;
  if (summaryQuery.error || listQuery.error) {
    const err = summaryQuery.error || listQuery.error;
    return (
      <ErrorBanner
        message={err instanceof Error ? err.message : 'Unable to load patient records'}
        onRetry={() => {
          void summaryQuery.refetch();
          void listQuery.refetch();
        }}
      />
    );
  }

  const summary = summaryQuery.data;
  const patients = listQuery.data?.items ?? [];
  const totalPages = Math.max(1, listQuery.data?.totalPages ?? 1);

  function handleCreatePatient(e: FormEvent) {
    e.preventDefault();
    setCreateError(null);
    createMutation.mutate();
  }

  return (
    <div className="space-y-6">
      {/* Header + Prominent Clinical Actions */}
      <section className="rounded-2xl border border-slate-200/80 bg-gradient-to-r from-white via-blue-50/60 to-teal-50/70 p-5 shadow-xs dark:border-slate-800 dark:from-slate-900 dark:via-slate-900 dark:to-teal-950/30">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-teal-600 text-white shadow-sm">
              <Stethoscope className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                Patient Records
              </h1>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Confidential visit-wise clinical photo & video folders • Private storage with audit
                logging
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => {
                setWizardAction('camera');
                setWizardOpen(true);
              }}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-teal-700"
            >
              <Camera className="h-4 w-4" />
              Capture Camera
            </button>
            <button
              type="button"
              onClick={() => {
                setWizardAction('upload');
                setWizardOpen(true);
              }}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white shadow-xs transition hover:bg-blue-700"
            >
              <UploadCloud className="h-4 w-4" />
              Upload Media
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <FolderPlus className="h-4 w-4 text-teal-600" />
              New Patient
            </button>
          </div>
        </div>
      </section>

      {/* Clinical Statistics */}
      {summary ? (
        <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950 dark:text-blue-400">
                <Users className="h-5 w-5" />
              </div>
              <div>
                <div className="text-xl font-bold">{summary.totalPatients}</div>
                <div className="text-xs text-slate-500">Patients</div>
              </div>
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-50 text-teal-600 dark:bg-teal-950 dark:text-teal-400">
                <Stethoscope className="h-5 w-5" />
              </div>
              <div>
                <div className="text-xl font-bold">{summary.totalVisits}</div>
                <div className="text-xs text-slate-500">Recorded Visits</div>
              </div>
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-400">
                <ImageIcon className="h-5 w-5" />
              </div>
              <div>
                <div className="text-xl font-bold">{summary.totalPhotos}</div>
                <div className="text-xs text-slate-500">Clinical Photos</div>
              </div>
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-50 text-cyan-600 dark:bg-cyan-950 dark:text-cyan-400">
                <Video className="h-5 w-5" />
              </div>
              <div>
                <div className="text-xl font-bold">{summary.totalVideos}</div>
                <div className="text-xs text-slate-500">Clinical Videos</div>
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {/* Search, Filter & Sort Bar */}
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs md:flex-row md:items-center dark:border-slate-800 dark:bg-slate-900">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search patient by name or Patient ID (e.g., PT-2026-...)"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pr-4 pl-10 text-sm outline-hidden focus:border-teal-500 dark:border-slate-700 dark:bg-slate-800"
          />
        </div>
        <input
          type="text"
          value={diseaseFilter}
          onChange={(e) => {
            setDiseaseFilter(e.target.value);
            setPage(1);
          }}
          placeholder="Filter by disease..."
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs md:w-48 dark:border-slate-700 dark:bg-slate-800"
        />
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as typeof sort)}
          className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-medium dark:border-slate-700 dark:bg-slate-800"
        >
          <option value="latest_visit">Sort: Latest Visit</option>
          <option value="newest">Sort: Recently Created</option>
          <option value="name">Sort: Patient Name</option>
          <option value="media">Sort: Most Media</option>
        </select>
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Patient Folders List / Table */}
        <div className="space-y-4 xl:col-span-8">
          {patients.length === 0 ? (
            <EmptyState
              icon={<Stethoscope className="h-6 w-6 text-teal-600" />}
              title="No patient folders yet"
              description="Create a patient folder or tap Capture Camera / Upload Media to record the first patient visit."
              action={
                <button
                  type="button"
                  onClick={() => {
                    setWizardAction('menu');
                    setWizardOpen(true);
                  }}
                  className="rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
                >
                  Start First Patient Visit
                </button>
              }
            />
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden overflow-x-auto rounded-2xl border border-slate-200/80 bg-white shadow-xs md:block dark:border-slate-800 dark:bg-slate-900">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800/60">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Patient Name</th>
                      <th className="px-4 py-3 font-semibold">Patient ID</th>
                      <th className="px-4 py-3 font-semibold">Latest Visit</th>
                      <th className="px-4 py-3 font-semibold">Disease</th>
                      <th className="px-4 py-3 font-semibold">Visits</th>
                      <th className="px-4 py-3 font-semibold">Media</th>
                      <th className="px-4 py-3 text-right font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {patients.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3">
                          <Link
                            to={`/patients/${p.id}`}
                            className="font-semibold text-blue-700 hover:underline dark:text-blue-400"
                          >
                            {p.patientName}
                          </Link>
                          {p.referenceInfo ? (
                            <div className="text-[11px] text-slate-400">{p.referenceInfo}</div>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-teal-700 dark:text-teal-300">
                          {p.patientReferenceId}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-500">
                          {p.latestVisitDate ? formatDateTime(p.latestVisitDate).date : 'No visits'}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {p.latestDiseaseName ? (
                            <div>
                              <span className="font-medium">{p.latestDiseaseName}</span>
                              {p.latestDiseaseStage ? (
                                <span className="ml-1.5 rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                                  {p.latestDiseaseStage}
                                </span>
                              ) : null}
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold">{p.totalVisits}</td>
                        <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                          {p.totalPhotos}P • {p.totalVideos}V
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Link
                            to={`/patients/${p.id}`}
                            className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 dark:bg-blue-950 dark:text-blue-300"
                          >
                            <FolderOpen className="h-3.5 w-3.5" /> Open
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Touch-Friendly Patient Cards */}
              <div className="grid grid-cols-1 gap-3 md:hidden">
                {patients.map((p) => (
                  <Link
                    key={p.id}
                    to={`/patients/${p.id}`}
                    className="block rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs active:scale-[0.99] dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                          {p.patientName}
                        </h3>
                        <span className="mt-0.5 inline-block rounded-md bg-teal-50 px-2 py-0.5 font-mono text-xs font-semibold text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                          {p.patientReferenceId}
                        </span>
                      </div>
                      <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                        {p.totalVisits} visit(s)
                      </span>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs text-slate-500 dark:border-slate-800">
                      <span>{p.latestDiseaseName ?? 'No diagnosis recorded'}</span>
                      <span>
                        {p.totalPhotos} photos • {p.totalVideos} videos
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-400">
                      Latest visit:{' '}
                      {p.latestVisitDate ? formatDateTime(p.latestVisitDate).date : 'Pending'}
                    </div>
                  </Link>
                ))}
              </div>

              {totalPages > 1 ? (
                <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-900">
                  <span>
                    Page {page} of {totalPages}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 disabled:opacity-40"
                    >
                      <ChevronLeft className="h-4 w-4" /> Prev
                    </button>
                    <button
                      type="button"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 disabled:opacity-40"
                    >
                      Next <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ) : null}
            </>
          )}
        </div>

        {/* Recent Patient Activity */}
        <aside className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs xl:col-span-4 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-base font-semibold">Recent Patient Activity</h2>
          <p className="text-xs text-slate-500">Clinical audit log for authorized staff</p>
          {summary && summary.recentActivity.length > 0 ? (
            <ul className="mt-4 space-y-3">
              {summary.recentActivity.map((act) => (
                <li key={act.id} className="flex items-start gap-3 text-xs">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-50 font-bold text-teal-700 dark:bg-teal-950 dark:text-teal-300">
                    {act.memberName.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p>
                      <span className="font-semibold">{act.memberName}</span>{' '}
                      <span className="text-slate-500">
                        {act.actionType.replace(/^PATIENT_/, '').replace(/_/g, ' ').toLowerCase()}
                      </span>
                      {typeof act.metadata?.patientName === 'string' ? (
                        <span className="font-semibold"> — {act.metadata.patientName}</span>
                      ) : null}
                    </p>
                    <p className="text-[11px] text-slate-400">{formatRelativeTime(act.createdAt)}</p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-xs text-slate-500">No clinical activity logged yet.</p>
          )}
        </aside>
      </div>

      {/* Create Empty Patient Modal */}
      {createOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold">Create New Patient Folder</h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {createError ? (
              <div className="mb-3 rounded-xl bg-red-50 p-3 text-xs text-red-700">{createError}</div>
            ) : null}
            <form onSubmit={handleCreatePatient} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold">Patient Name *</label>
                <input
                  type="text"
                  required
                  value={patientName}
                  onChange={(e) => setPatientName(e.target.value)}
                  placeholder="Full patient name"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">Unique Patient ID *</label>
                <input
                  type="text"
                  required
                  value={patientRefId}
                  onChange={(e) => setPatientRefId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold">
                  Optional Reference Info
                </label>
                <input
                  type="text"
                  value={referenceInfo}
                  onChange={(e) => setReferenceInfo(e.target.value)}
                  placeholder="Age, gender, or medical record notes"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <button
                type="submit"
                disabled={createMutation.isPending}
                className="w-full rounded-xl bg-teal-600 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                {createMutation.isPending ? 'Creating...' : 'Create Patient Folder'}
              </button>
            </form>
          </div>
        </div>
      ) : null}

      <PatientMediaIntakeWizard
        open={wizardOpen}
        initialAction={wizardAction}
        onClose={() => setWizardOpen(false)}
        onCompleted={(patientId) => {
          setWizardOpen(false);
          navigate(`/patients/${patientId}`);
        }}
      />
    </div>
  );
}
