import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Megaphone, RefreshCw } from 'lucide-react';
import { api } from '../../lib/api';
import { LoadingPanel, StatusBadge } from '../../components/ui';

export function AdminMonitoringPage() {
  const qc = useQueryClient();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [severity, setSeverity] = useState<'INFO' | 'MAINTENANCE' | 'WARNING'>('INFO');

  const { data: outboxData, isLoading: loadingOutbox } = useQuery({
    queryKey: ['admin-outbox'],
    queryFn: () =>
      api.get<{
        jobs: Array<{
          id: string;
          jobType: string;
          status: string;
          attempts: number;
          lastError: string | null;
          createdAt: string;
        }>;
      }>('/admin/outbox'),
  });

  const { data: annData } = useQuery({
    queryKey: ['admin-announcements'],
    queryFn: () =>
      api.get<{
        announcements: Array<{
          id: string;
          title: string;
          body: string;
          severity: string;
          isActive: boolean;
          publishedAt: string;
        }>;
      }>('/admin/announcements'),
  });

  const retryMutation = useMutation({
    mutationFn: (id: string) => api.post(`/admin/outbox/${id}/retry`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-outbox'] }),
  });

  const publishMutation = useMutation({
    mutationFn: () =>
      api.post('/admin/announcements', { title, body, severity, targetScope: 'ALL_USERS' }),
    onSuccess: () => {
      setTitle('');
      setBody('');
      qc.invalidateQueries({ queryKey: ['admin-announcements'] });
      qc.invalidateQueries({ queryKey: ['announcements'] });
    },
  });

  if (loadingOutbox) return <LoadingPanel label="Loading monitoring queues..." />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-extrabold text-[#0D1A33]">
          Outbox Jobs & Scoped Announcements
        </h1>
        <p className="mt-0.5 text-sm text-slate-500">
          Monitor delivery queues, safely retry failed email/notification jobs, and publish notices
        </p>
      </div>

      {/* Outbox Queue */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-100 px-6 py-4">
          <h2 className="font-display text-base font-bold text-[#0D1A33]">
            Background Delivery Outbox
          </h2>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-5 py-3">Job Type</th>
              <th className="px-5 py-3">Status</th>
              <th className="px-5 py-3">Attempts</th>
              <th className="px-5 py-3">Last Error</th>
              <th className="px-5 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {outboxData?.jobs.map((j) => (
              <tr key={j.id}>
                <td className="px-5 py-3 font-bold text-[#0D1A33]">{j.jobType}</td>
                <td className="px-5 py-3">
                  <StatusBadge status={j.status} />
                </td>
                <td className="px-5 py-3 tabular-nums">{j.attempts}</td>
                <td className="max-w-xs truncate px-5 py-3 text-rose-600">
                  {j.lastError || '-'}
                </td>
                <td className="px-5 py-3 text-right">
                  {j.status !== 'COMPLETED' && (
                    <button
                      type="button"
                      onClick={() => retryMutation.mutate(j.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#0D1A33] px-3 py-1 font-semibold text-white"
                    >
                      <RefreshCw className="h-3 w-3 text-[#FF6A2B]" /> Safe Retry
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Announcements */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="flex items-center gap-2 font-display text-base font-bold text-[#0D1A33]">
            <Megaphone className="h-4 w-4 text-[#FF6A2B]" /> Publish Platform Notice
          </h2>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              publishMutation.mutate();
            }}
            className="mt-4 space-y-3"
          >
            <input
              type="text"
              required
              minLength={4}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Notice title"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              value={severity}
              onChange={(e) => setSeverity(e.target.value as 'INFO' | 'MAINTENANCE' | 'WARNING')}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="INFO">Info</option>
              <option value="MAINTENANCE">Scheduled Maintenance</option>
              <option value="WARNING">Advisory Warning</option>
            </select>
            <textarea
              rows={3}
              required
              minLength={10}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Announcement details..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="rounded-xl bg-[#FF6A2B] px-5 py-2 text-sm font-semibold text-white"
            >
              Publish Notice
            </button>
          </form>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="font-display text-base font-bold text-[#0D1A33]">Active Notices</h2>
          <div className="mt-3 space-y-2.5">
            {annData?.announcements.map((a) => (
              <div key={a.id} className="rounded-xl border border-slate-200 p-3 text-xs">
                <div className="flex items-center justify-between">
                  <strong className="text-[#0D1A33]">{a.title}</strong>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.patch(`/admin/announcements/${a.id}`, { isActive: !a.isActive });
                      qc.invalidateQueries({ queryKey: ['admin-announcements'] });
                    }}
                    className="font-semibold text-[#FF6A2B] hover:underline"
                  >
                    {a.isActive ? 'Deactivate' : 'Activate'}
                  </button>
                </div>
                <p className="mt-1 text-slate-600">{a.body}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
