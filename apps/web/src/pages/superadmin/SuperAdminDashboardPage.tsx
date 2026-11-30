import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Activity,
  Building2,
  Database,
  FileCheck2,
  ShieldAlert,
  TrendingUp,
} from 'lucide-react';
import { api } from '../../lib/api';
import { LoadingPanel, Money, StatCard, StatusBadge } from '../../components/ui';

export function SuperAdminDashboardPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['superadmin-dashboard'],
    queryFn: () =>
      api.get<{
        kpis: {
          activeBusinesses: number;
          suspendedBusinesses: number;
          closedBusinesses: number;
          totalUsers: number;
          totalAdmins: number;
          pendingApprovals: number;
          pendingPrivacy: number;
          openTickets: number;
          escalatedTickets: number;
          totalIssuedInvoices: number;
          tenantProcessedVolume: string;
          volumeNote: string;
          failedOutbox: number;
        };
        tenantGrowth: Array<{ month: string; newTenants: number }>;
      }>('/superadmin/dashboard'),
  });

  const { data: health } = useQuery({
    queryKey: ['superadmin-health'],
    queryFn: () =>
      api.get<{
        database: { status: string; latencyMs: number };
        outbox: { pending: number; failed: number; completed: number };
        uptimeSeconds: number;
        backupPolicy: { schedule?: string; rpoHours?: number; rtoHours?: number; status?: string };
      }>('/superadmin/system-health'),
  });

  if (isLoading || !data) return <LoadingPanel label="Loading global governance console..." />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#0D1A33]">
            Global Platform Governance
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Tenant lifecycle, privileged access approvals, platform health, and compliance audit
          </p>
        </div>
        <Link
          to="/super-admin/approvals"
          className="inline-flex items-center gap-2 rounded-xl bg-[#FF6A2B] px-4 py-2 text-xs font-semibold text-white"
        >
          <ShieldAlert className="h-4 w-4" />
          Review Approvals ({data.kpis.pendingApprovals + data.kpis.pendingPrivacy})
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title="Active Tenants"
          value={data.kpis.activeBusinesses}
          subtitle={`${data.kpis.suspendedBusinesses} suspended • ${data.kpis.closedBusinesses} closed`}
          icon={<Building2 className="h-5 w-5 text-[#0D1A33]" />}
          accent="navy"
        />
        <StatCard
          title="Tenant Processed Volume"
          value={<Money value={data.kpis.tenantProcessedVolume} />}
          subtitle={`${data.kpis.totalIssuedInvoices} issued invoices • Not platform revenue`}
          icon={<TrendingUp className="h-5 w-5 text-[#FF6A2B]" />}
          accent="orange"
        />
        <StatCard
          title="Pending Approvals"
          value={data.kpis.pendingApprovals + data.kpis.pendingPrivacy}
          subtitle={`${data.kpis.pendingApprovals} access/suspensions • ${data.kpis.pendingPrivacy} privacy`}
          icon={<FileCheck2 className="h-5 w-5 text-[#8FB4E3]" />}
          accent="blue"
        />
        <StatCard
          title="Support & Escalations"
          value={data.kpis.escalatedTickets}
          subtitle={`${data.kpis.openTickets} active tickets • ${data.kpis.totalAdmins} admins`}
          icon={<Activity className="h-5 w-5 text-emerald-600" />}
          accent="emerald"
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <h2 className="flex items-center gap-2 font-display text-base font-bold text-[#0D1A33]">
            <Database className="h-4 w-4 text-[#FF6A2B]" /> Infrastructure & Backup Readiness
          </h2>
          {health && (
            <div className="mt-4 space-y-3 text-xs">
              <div className="flex items-center justify-between rounded-xl bg-slate-50 p-3">
                <span className="font-semibold text-slate-600">PostgreSQL Health</span>
                <div className="flex items-center gap-2">
                  <StatusBadge status="ACTIVE" label={health.database.status} />
                  <span className="font-bold text-[#0D1A33] tabular-nums">
                    {health.database.latencyMs} ms
                  </span>
                </div>
              </div>
              <div className="flex items-center justify-between rounded-xl bg-slate-50 p-3">
                <span className="font-semibold text-slate-600">Delivery Outbox Queue</span>
                <span className="font-bold text-[#0D1A33] tabular-nums">
                  {health.outbox.completed} done • {health.outbox.pending} pending •{' '}
                  <span className={health.outbox.failed > 0 ? 'text-rose-600' : ''}>
                    {health.outbox.failed} failed
                  </span>
                </span>
              </div>
              <div className="flex items-center justify-between rounded-xl bg-slate-50 p-3">
                <span className="font-semibold text-slate-600">Backup Policy (RPO / RTO)</span>
                <span className="font-bold text-[#0D1A33]">
                  {health.backupPolicy.rpoHours ?? 24}h RPO / {health.backupPolicy.rtoHours ?? 4}h RTO
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <h2 className="font-display text-base font-bold text-[#0D1A33]">
            Tenant Registration Growth
          </h2>
          <p className="text-xs text-slate-500">New business workspaces created per month</p>
          <div className="mt-4 space-y-2.5">
            {data.tenantGrowth.map((g) => (
              <div key={g.month} className="flex items-center gap-3 text-xs">
                <span className="w-20 font-semibold text-slate-600">{g.month}</span>
                <div className="h-3 flex-1 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-[#0D1A33]"
                    style={{ width: `${Math.min(100, g.newTenants * 25)}%` }}
                  />
                </div>
                <span className="w-10 text-right font-bold text-[#0D1A33] tabular-nums">
                  {g.newTenants}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
