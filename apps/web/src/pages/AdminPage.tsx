import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  HardDrive,
  KeyRound,
  MailPlus,
  RefreshCw,
  Shield,
  Sliders,
  UserPlus,
} from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { ErrorBanner, PageSkeleton } from '@/components/Common/StateViews';
import { apiRequest } from '@/lib/api';
import { formatBytes, formatDateTime } from '@/lib/format';
import type {
  ActivityLogItem,
  MemberProfile,
  PaginatedResponse,
  StorageUsageSummary,
} from '@/types/domain';

interface AdminOverview {
  members: { total: number; active: number; inactive: number };
  files: { total: number; uploadedToday: number };
  storage: StorageUsageSummary;
  transfers: { totalUploadBytes: number; totalDownloadBytes: number; totalDownloadsCount: number };
  health: { database: string; storage: string };
}

export function AdminPage() {
  const queryClient = useQueryClient();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [createRole, setCreateRole] = useState<'MEMBER' | 'DOCTOR' | 'ADMIN'>('DOCTOR');

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<'MEMBER' | 'DOCTOR' | 'ADMIN'>('DOCTOR');

  const [maxStorageGb, setMaxStorageGb] = useState('1024');
  const [maxFileMb, setMaxFileMb] = useState('5120');
  const [maxDailyGb, setMaxDailyGb] = useState('50');
  const [maxConcurrent, setMaxConcurrent] = useState('3');
  const [extensionsCsv, setExtensionsCsv] = useState('');

  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const overviewQuery = useQuery({
    queryKey: ['admin-overview'],
    queryFn: () => apiRequest<AdminOverview>('/api/admin/overview'),
  });

  const membersQuery = useQuery({
    queryKey: ['admin-members'],
    queryFn: () =>
      apiRequest<PaginatedResponse<MemberProfile>>('/api/admin/members?page=1&pageSize=100'),
  });

  const memberActivityQuery = useQuery({
    queryKey: ['admin-member-activity', selectedMemberId],
    enabled: Boolean(selectedMemberId),
    queryFn: () =>
      apiRequest<PaginatedResponse<ActivityLogItem>>(
        `/api/admin/members/${selectedMemberId}/activity?page=1&pageSize=20`,
      ),
  });

  useEffect(() => {
    const s = overviewQuery.data?.storage;
    if (!s) return;
    setMaxStorageGb(String(Math.round(s.maxStorageBytes / (1024 * 1024 * 1024))));
    setMaxFileMb(String(Math.round(s.maxFileSizeBytes / (1024 * 1024))));
    setMaxDailyGb(String(Math.round(s.maxDailyUploadBytes / (1024 * 1024 * 1024))));
    setMaxConcurrent(String(s.maxConcurrentUploads));
    setExtensionsCsv(s.allowedExtensions.join(', '));
  }, [overviewQuery.data?.storage]);

  const createMemberMutation = useMutation({
    mutationFn: (payload: {
      fullName: string;
      email: string;
      password: string;
      role: 'MEMBER' | 'DOCTOR' | 'ADMIN';
    }) =>
      apiRequest<{ member: MemberProfile }>('/api/admin/members', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setFeedback(`Created active ${res.member.role} account: ${res.member.email}`);
      setFullName('');
      setEmail('');
      setPassword('');
      void queryClient.invalidateQueries({ queryKey: ['admin-members'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to create member'),
  });

  const inviteMutation = useMutation({
    mutationFn: (payload: {
      email: string;
      fullName?: string;
      role: 'MEMBER' | 'DOCTOR' | 'ADMIN';
    }) =>
      apiRequest<{ member: MemberProfile }>('/api/admin/invitations', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setFeedback(`Invitation sent to ${res.member.email}`);
      setInviteEmail('');
      setInviteName('');
      void queryClient.invalidateQueries({ queryKey: ['admin-members'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to send invite'),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'ACTIVE' | 'INACTIVE' }) =>
      apiRequest(`/api/admin/members/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-members'] });
      void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
    },
  });

  const resetAccessMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ reset: boolean }>(`/api/admin/members/${id}/reset-access`, { method: 'POST' }),
    onSuccess: () => setFeedback('Member sessions revoked and password recovery link generated.'),
  });

  const updateStorageMutation = useMutation({
    mutationFn: () =>
      apiRequest('/api/admin/storage-settings', {
        method: 'PATCH',
        body: JSON.stringify({
          maxStorageBytes: Math.max(1, Number(maxStorageGb)) * 1024 * 1024 * 1024,
          maxFileSizeBytes: Math.max(1, Number(maxFileMb)) * 1024 * 1024,
          maxDailyUploadBytes: Math.max(1, Number(maxDailyGb)) * 1024 * 1024 * 1024,
          maxConcurrentUploads: Math.min(20, Math.max(1, Number(maxConcurrent))),
          allowedExtensions: extensionsCsv
            .split(',')
            .map((s) => s.trim().toLowerCase())
            .filter(Boolean),
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setFeedback('Storage quotas and allowed extensions updated.');
      void queryClient.invalidateQueries({ queryKey: ['admin-overview'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err) => setErrorMsg(err instanceof Error ? err.message : 'Failed to update settings'),
  });

  const cleanupMutation = useMutation({
    mutationFn: () => apiRequest<{ cleanedCount: number }>('/api/admin/cleanup-sessions', { method: 'POST' }),
    onSuccess: (res) => setFeedback(`Cleaned ${res.cleanedCount} expired upload session(s).`),
  });

  if (overviewQuery.isLoading || membersQuery.isLoading) return <PageSkeleton rows={4} />;
  if (overviewQuery.error) {
    return (
      <ErrorBanner
        message={
          overviewQuery.error instanceof Error
            ? overviewQuery.error.message
            : 'Failed to load Admin dashboard'
        }
        onRetry={() => void overviewQuery.refetch()}
      />
    );
  }

  const overview = overviewQuery.data;
  const members = membersQuery.data?.items ?? [];

  function handleCreateMember(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    createMemberMutation.mutate({ fullName, email, password, role: createRole });
  }

  function handleInviteMember(e: FormEvent) {
    e.preventDefault();
    setFeedback(null);
    inviteMutation.mutate({
      email: inviteEmail,
      role: inviteRole,
      ...(inviteName.trim() ? { fullName: inviteName.trim() } : {}),
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white">
            <Shield className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold">Admin Control Panel</h1>
            <p className="text-xs text-slate-500">
              Manage members, quotas, cloud storage health, and audit activity.
            </p>
          </div>
        </div>
        {overview ? (
          <div className="flex items-center gap-3 text-xs">
            <div className="text-right">
              <div className="font-semibold">
                DB: {overview.health.database} • GCS: {overview.health.storage}
              </div>
              <div className="text-slate-500">
                {formatBytes(overview.storage.usedBytes)} /{' '}
                {formatBytes(overview.storage.maxStorageBytes)} ({overview.storage.usagePercent}%)
              </div>
            </div>
            <button
              type="button"
              disabled={cleanupMutation.isPending}
              onClick={() => cleanupMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Cleanup Stale Uploads
            </button>
          </div>
        ) : null}
      </div>

      {feedback ? (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-200">
          {feedback}
        </div>
      ) : null}
      {errorMsg ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-800 dark:border-red-900/60 dark:bg-red-950/60 dark:text-red-200">
          {errorMsg}
        </div>
      ) : null}

      {overview && overview.storage.warningLevel >= 70 ? (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
          <div>
            <p className="font-bold">
              Billing & Storage Threshold Warning ({overview.storage.warningLevel}%)
            </p>
            <p className="mt-1">
              {overview.storage.quotaReached
                ? 'Storage limit reached (100%). New uploads are halted automatically while existing files remain downloadable. TeamVault never purchases paid storage automatically.'
                : 'Usage has crossed a configured threshold. Review storage settings or clean up large unused files.'}
            </p>
          </div>
        </div>
      ) : null}

      {overview ? (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs text-slate-500">Total Members</div>
            <div className="mt-1 text-2xl font-bold">{overview.members.total}</div>
            <div className="text-xs text-emerald-600">
              Active {overview.members.active} • Inactive {overview.members.inactive}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs text-slate-500">Total Shared Files</div>
            <div className="mt-1 text-2xl font-bold">{overview.files.total}</div>
            <div className="text-xs text-slate-400">+{overview.files.uploadedToday} today</div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs text-slate-500">Total Upload Volume</div>
            <div className="mt-1 text-2xl font-bold">
              {formatBytes(overview.transfers.totalUploadBytes)}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs text-slate-500">Total Download Volume</div>
            <div className="mt-1 text-2xl font-bold">
              {formatBytes(overview.transfers.totalDownloadBytes)}
            </div>
          </div>
        </div>
      ) : null}

      {/* Invite & Create Member Forms */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center gap-2">
            <MailPlus className="h-5 w-5 text-blue-600" />
            <h2 className="text-base font-semibold">Invite Member by Email</h2>
          </div>
          <form onSubmit={handleInviteMember} className="space-y-3">
            <input
              type="text"
              value={inviteName}
              onChange={(e) => setInviteName(e.target.value)}
              placeholder="Full name (optional)"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
            <input
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="doctor@clinic.com"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as 'MEMBER' | 'DOCTOR' | 'ADMIN')}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="DOCTOR">Role: DOCTOR (Patient Records + Shared Files)</option>
              <option value="MEMBER">Role: MEMBER (Shared Files Only)</option>
              <option value="ADMIN">Role: ADMIN (Full Control)</option>
            </select>
            <button
              type="submit"
              disabled={inviteMutation.isPending}
              className="w-full rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {inviteMutation.isPending ? 'Sending Invitation...' : 'Send Invite Email'}
            </button>
          </form>
        </section>

        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center gap-2">
            <UserPlus className="h-5 w-5 text-blue-600" />
            <h2 className="text-base font-semibold">Create Member Directly</h2>
          </div>
          <form onSubmit={handleCreateMember} className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Full name"
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="member@company.com"
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Initial password (min 8 chars)"
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
              <select
                value={createRole}
                onChange={(e) => setCreateRole(e.target.value as 'MEMBER' | 'DOCTOR' | 'ADMIN')}
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="DOCTOR">DOCTOR (Patient Records + Files)</option>
                <option value="MEMBER">MEMBER (Shared Files Only)</option>
                <option value="ADMIN">ADMIN (Full Control)</option>
              </select>
            </div>
            <button
              type="submit"
              disabled={createMemberMutation.isPending}
              className="w-full rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {createMemberMutation.isPending ? 'Creating...' : 'Create Active Member'}
            </button>
          </form>
        </section>
      </div>

      {/* Storage Quotas & Allowed Extensions */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex items-center gap-2">
          <Sliders className="h-5 w-5 text-blue-600" />
          <h2 className="text-base font-semibold">Storage Quotas & Allowed Formats</h2>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-xs">
            <span className="font-semibold text-slate-600 dark:text-slate-300">
              Total Quota (GiB)
            </span>
            <input
              type="number"
              min={1}
              value={maxStorageGb}
              onChange={(e) => setMaxStorageGb(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
          </label>
          <label className="text-xs">
            <span className="font-semibold text-slate-600 dark:text-slate-300">
              Max File Size (MiB)
            </span>
            <input
              type="number"
              min={1}
              value={maxFileMb}
              onChange={(e) => setMaxFileMb(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
          </label>
          <label className="text-xs">
            <span className="font-semibold text-slate-600 dark:text-slate-300">
              Daily Upload Cap (GiB)
            </span>
            <input
              type="number"
              min={1}
              value={maxDailyGb}
              onChange={(e) => setMaxDailyGb(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
          </label>
          <label className="text-xs">
            <span className="font-semibold text-slate-600 dark:text-slate-300">
              Max Concurrent Uploads
            </span>
            <input
              type="number"
              min={1}
              max={20}
              value={maxConcurrent}
              onChange={(e) => setMaxConcurrent(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
          </label>
        </div>
        <label className="mt-3 block text-xs">
          <span className="font-semibold text-slate-600 dark:text-slate-300">
            Allowed File Extensions (comma separated)
          </span>
          <input
            type="text"
            value={extensionsCsv}
            onChange={(e) => setExtensionsCsv(e.target.value)}
            className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
          />
        </label>
        <div className="mt-4 flex justify-end">
          <button
            type="button"
            disabled={updateStorageMutation.isPending}
            onClick={() => updateStorageMutation.mutate()}
            className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {updateStorageMutation.isPending ? 'Saving...' : 'Save Quota Settings'}
          </button>
        </div>
      </section>

      {/* Member Management Table */}
      <section className="overflow-x-auto rounded-2xl border border-slate-200/80 bg-white shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <h2 className="text-base font-semibold">Members ({members.length})</h2>
          <HardDrive className="h-4 w-4 text-slate-400" />
        </div>
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800/60">
            <tr>
              <th className="px-4 py-3 font-semibold">Name</th>
              <th className="px-4 py-3 font-semibold">Email</th>
              <th className="px-4 py-3 font-semibold">Role</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 text-right font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {members.map((m) => (
              <tr key={m.id}>
                <td className="px-4 py-3 font-medium">{m.fullName}</td>
                <td className="px-4 py-3 text-xs text-slate-500">{m.email}</td>
                <td className="px-4 py-3 text-xs font-semibold">{m.role}</td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                      m.status === 'ACTIVE'
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                        : 'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300'
                    }`}
                  >
                    {m.status}
                  </span>
                </td>
                <td className="px-4 py-3 text-right">
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSelectedMemberId((cur) => (cur === m.id ? null : m.id))}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                    >
                      <Activity className="h-3.5 w-3.5" /> Activity
                    </button>
                    {m.role !== 'ADMIN' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => resetAccessMutation.mutate(m.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                        >
                          <KeyRound className="h-3.5 w-3.5" /> Reset
                        </button>
                        <button
                          type="button"
                          disabled={statusMutation.isPending}
                          onClick={() =>
                            statusMutation.mutate({
                              id: m.id,
                              status: m.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE',
                            })
                          }
                          className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                            m.status === 'ACTIVE'
                              ? 'bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-950/60 dark:text-red-300'
                              : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300'
                          }`}
                        >
                          {m.status === 'ACTIVE' ? 'Deactivate' : 'Activate'}
                        </button>
                      </>
                    ) : (
                      <span className="text-xs text-slate-400">Protected</span>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {selectedMemberId ? (
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold">Member Activity Details</h2>
            <button
              type="button"
              onClick={() => setSelectedMemberId(null)}
              className="text-xs font-medium text-blue-600 hover:underline"
            >
              Close
            </button>
          </div>
          {memberActivityQuery.isLoading ? (
            <p className="text-xs text-slate-500">Loading member activity...</p>
          ) : (memberActivityQuery.data?.items.length ?? 0) === 0 ? (
            <p className="text-xs text-slate-500">No activity recorded for this member yet.</p>
          ) : (
            <ul className="divide-y divide-slate-200 text-xs dark:divide-slate-800">
              {memberActivityQuery.data?.items.map((a) => {
                const { date, time } = formatDateTime(a.createdAt);
                return (
                  <li key={a.id} className="flex items-center justify-between py-2">
                    <span>
                      <strong>{a.actionType}</strong> {a.fileName ? `— ${a.fileName}` : ''}
                    </span>
                    <span className="text-slate-400">
                      {date} {time}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}
