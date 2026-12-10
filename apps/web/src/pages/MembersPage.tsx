import { useQuery } from '@tanstack/react-query';
import { Shield, Users } from 'lucide-react';
import { EmptyState, ErrorBanner, PageSkeleton } from '@/components/Common/StateViews';
import { apiRequest } from '@/lib/api';
import type { MemberProfile, PaginatedResponse } from '@/types/domain';

export function MembersPage() {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['members-directory'],
    queryFn: () => apiRequest<PaginatedResponse<MemberProfile>>('/api/members?page=1&pageSize=100'),
  });

  if (isLoading) return <PageSkeleton rows={3} />;
  if (error) {
    return (
      <ErrorBanner
        message={error instanceof Error ? error.message : 'Unable to load members directory'}
        onRetry={() => void refetch()}
      />
    );
  }

  const members = data?.items ?? [];

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <h1 className="text-lg font-bold">TeamVault Members</h1>
        <p className="text-xs text-slate-500">
          Authorized members sharing the common TeamVault cloud storage library.
        </p>
      </div>

      {members.length === 0 ? (
        <EmptyState
          icon={<Users className="h-6 w-6" />}
          title="No active members found"
          description="Administrators can invite or provision members from the Admin Panel."
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {members.map((member) => (
            <div
              key={member.id}
              className="flex items-center gap-3.5 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-blue-600 text-sm font-bold text-white">
                {member.fullName.slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="truncate text-sm font-semibold">{member.fullName}</p>
                  {member.role === 'ADMIN' ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                      <Shield className="h-3 w-3" /> ADMIN
                    </span>
                  ) : null}
                </div>
                <p className="truncate text-xs text-slate-500">{member.email}</p>
                <span
                  className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    member.status === 'ACTIVE'
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                  }`}
                >
                  {member.status}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
