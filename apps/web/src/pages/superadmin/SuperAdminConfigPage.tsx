import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, Sliders } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { LoadingPanel, PageEnter } from '../../components/ui';

export function SuperAdminConfigPage() {
  const qc = useQueryClient();
  const { refetchAuth } = useAuth();
  const [auditFilter, setAuditFilter] = useState('');
  const [errNotice, setErrNotice] = useState('');

  const { data: settingsData, isLoading } = useQuery({
    queryKey: ['superadmin-settings'],
    queryFn: () =>
      api.get<{
        settings: Array<{
          key: string;
          valueJson: Record<string, unknown>;
          description: string | null;
          updatedAt: string;
        }>;
      }>('/superadmin/settings'),
  });

  const { data: auditData } = useQuery({
    queryKey: ['superadmin-audit', auditFilter],
    queryFn: () =>
      api.get<{
        events: Array<{
          id: string;
          action: string;
          actorEmail: string | null;
          actorRole: string | null;
          resourceType: string;
          ipAddress: string | null;
          createdAt: string;
        }>;
      }>(`/superadmin/audit?action=${encodeURIComponent(auditFilter)}`),
  });

  const updateFlagsMutation = useMutation({
    mutationFn: (nextFlags: Record<string, unknown>) =>
      api.put('/superadmin/settings/feature_flags', { valueJson: nextFlags }),
    onSuccess: async () => {
      setErrNotice('');
      qc.invalidateQueries({ queryKey: ['superadmin-settings'] });
      await refetchAuth();
    },
    onError: (err) => setErrNotice(err instanceof Error ? err.message : 'Failed to update flags'),
  });

  if (isLoading) return <LoadingPanel label="Loading platform configuration..." />;

  const flagsSetting = settingsData?.settings.find((s) => s.key === 'feature_flags');
  const flags = (flagsSetting?.valueJson ?? {}) as Record<string, boolean>;

  const toggleFlag = (key: string) => {
    updateFlagsMutation.mutate({ ...flags, [key]: !flags[key] });
  };

  return (
    <PageEnter className="space-y-6">
      <div>
        <h1 className="font-display text-xl font-semibold text-[#0D1A33]">
          Platform Configuration & Immutable Audit Log
        </h1>
        <p className="mt-0.5 text-sm text-slate-500">
          Manage global feature flags, maintenance mode, and review append-only security events
        </p>
      </div>
      {errNotice && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700">
          {errNotice}
        </div>
      )}

      {/* Feature Flags */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-[#0D1A33]">
          <Sliders className="h-4 w-4 text-[#FF6A2B]" /> Feature Flags & Governance Controls
        </h2>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Object.entries(flags).map(([k, val]) => (
            <label
              key={k}
              className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs font-semibold text-[#0D1A33]"
            >
              <span>{k}</span>
              <input
                type="checkbox"
                checked={Boolean(val)}
                onChange={() => toggleFlag(k)}
                className="h-4 w-4 accent-[#FF6A2B]"
              />
            </label>
          ))}
        </div>
      </div>

      {/* Audit Log */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-6 py-4">
          <h2 className="font-display text-base font-bold text-[#0D1A33]">
            Immutable Security & Audit Events
          </h2>
          <div className="relative w-64">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={auditFilter}
              onChange={(e) => setAuditFilter(e.target.value)}
              placeholder="Filter by action..."
              className="w-full rounded-xl border border-slate-200 py-1.5 pl-8 pr-3 text-xs"
            />
          </div>
        </div>
        <div className="max-h-[460px] overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3">Action</th>
                <th className="px-5 py-3">Actor & Role</th>
                <th className="px-5 py-3">Resource</th>
                <th className="px-5 py-3">IP</th>
                <th className="px-5 py-3 text-right">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {auditData?.events.map((ev) => (
                <tr key={ev.id}>
                  <td className="px-5 py-3 font-bold text-[#0D1A33]">{ev.action}</td>
                  <td className="px-5 py-3 text-slate-600">
                    {ev.actorEmail || 'System'} ({ev.actorRole || '-'})
                  </td>
                  <td className="px-5 py-3 text-slate-500">{ev.resourceType}</td>
                  <td className="px-5 py-3 text-slate-400">{ev.ipAddress || '-'}</td>
                  <td className="px-5 py-3 text-right text-slate-400">
                    {new Date(ev.createdAt).toLocaleString('en-IN')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </PageEnter>
  );
}
