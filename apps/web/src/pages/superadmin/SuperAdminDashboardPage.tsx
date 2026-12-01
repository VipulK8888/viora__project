import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Activity,
  Building2,
  Clock,
  Crown,
  Database,
  FileCheck2,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  Users,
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
          freeUsers: number;
          paidUsers: number;
          pendingSubscriptionPayments: number;
          pendingSubscriptionAmount: string;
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
          <h1 className="font-display text-xl font-semibold text-[#0D1A33]">
            Global platform governance
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Tenant lifecycle, privileged access approvals, platform health, and compliance audit
          </p>
        </div>
        <Link
          to="/super-admin/approvals"
          className="inline-flex items-center gap-2 rounded-lg bg-[#FF6A2B] px-3.5 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-[#e5581c] transition-colors"
        >
          <ShieldAlert className="h-4 w-4" />
          Review approvals ({data.kpis.pendingApprovals + data.kpis.pendingPrivacy})
        </Link>
      </div>

      {/* Primary Platform Users & Subscriptions Metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard
          title="Total users"
          value={data.kpis.totalUsers}
          subtitle="Registered customer accounts"
          icon={<Users className="h-4.5 w-4.5 text-[#0D1A33]" />}
          accent="navy"
        />
        <StatCard
          title="Total admins"
          value={data.kpis.totalAdmins}
          subtitle="Operations administrators"
          icon={<ShieldCheck className="h-4.5 w-4.5 text-[#8FB4E3]" />}
          accent="blue"
        />
        <StatCard
          title="Free users"
          value={data.kpis.freeUsers}
          subtitle="Workspaces on 10 bills/day plan"
          icon={<Building2 className="h-4.5 w-4.5 text-slate-600" />}
          accent="navy"
        />
        <StatCard
          title="Paid users"
          value={data.kpis.paidUsers}
          subtitle="Active unlimited billing plans"
          icon={<Crown className="h-4.5 w-4.5 text-emerald-600" />}
          accent="emerald"
        />
        <StatCard
          title="Pending paid payments"
          value={data.kpis.pendingSubscriptionPayments}
          subtitle={`₹${Number(data.kpis.pendingSubscriptionAmount || 0).toLocaleString('en-IN')} awaiting review`}
          icon={<Clock className="h-4.5 w-4.5 text-[#FF6A2B]" />}
          accent={data.kpis.pendingSubscriptionPayments > 0 ? 'orange' : 'emerald'}
        />
      </div>

      {/* Governance & Tenant Volume Metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title="Active tenants"
          value={data.kpis.activeBusinesses}
          subtitle={`${data.kpis.suspendedBusinesses} suspended • ${data.kpis.closedBusinesses} closed`}
          icon={<Building2 className="h-4.5 w-4.5 text-[#0D1A33]" />}
          accent="navy"
        />
        <StatCard
          title="Tenant processed volume"
          value={<Money value={data.kpis.tenantProcessedVolume} />}
          subtitle={`${data.kpis.totalIssuedInvoices} issued invoices • Not platform revenue`}
          icon={<TrendingUp className="h-4.5 w-4.5 text-[#FF6A2B]" />}
          accent="orange"
        />
        <StatCard
          title="Pending approvals"
          value={data.kpis.pendingApprovals + data.kpis.pendingPrivacy}
          subtitle={`${data.kpis.pendingApprovals} access/suspensions • ${data.kpis.pendingPrivacy} privacy`}
          icon={<FileCheck2 className="h-4.5 w-4.5 text-[#8FB4E3]" />}
          accent="blue"
        />
        <StatCard
          title="Support & escalations"
          value={data.kpis.escalatedTickets}
          subtitle={`${data.kpis.openTickets} active tickets • ${data.kpis.totalAdmins} admins`}
          icon={<Activity className="h-4.5 w-4.5 text-emerald-600" />}
          accent="emerald"
        />
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <h2 className="flex items-center gap-2 font-display text-sm font-semibold text-[#0D1A33]">
            <Database className="h-4 w-4 text-[#FF6A2B]" /> Infrastructure and backup readiness
          </h2>
          {health && (
            <div className="mt-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between rounded-lg bg-slate-50 p-3 border border-slate-100">
                <span className="font-medium text-slate-600">PostgreSQL health</span>
                <div className="flex items-center gap-2">
                  <StatusBadge status="ACTIVE" label={health.database.status} />
                  <span className="font-semibold text-[#0D1A33] tabular-nums">
                    {health.database.latencyMs} ms
                  </span>
                </div>
              </div>
              <div className="flex items-center justify-between rounded-lg bg-slate-50 p-3 border border-slate-100">
                <span className="font-medium text-slate-600">Delivery outbox queue</span>
                <span className="font-semibold text-[#0D1A33] tabular-nums">
                  {health.outbox.completed} done • {health.outbox.pending} pending •{' '}
                  <span className={health.outbox.failed > 0 ? 'text-rose-600' : ''}>
                    {health.outbox.failed} failed
                  </span>
                </span>
              </div>
              <div className="flex items-center justify-between rounded-lg bg-slate-50 p-3 border border-slate-100">
                <span className="font-medium text-slate-600">Backup policy (RPO / RTO)</span>
                <span className="font-semibold text-[#0D1A33]">
                  {health.backupPolicy.rpoHours ?? 24}h RPO / {health.backupPolicy.rtoHours ?? 4}h RTO
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <h2 className="font-display text-sm font-semibold text-[#0D1A33]">
            Tenant registration growth
          </h2>
          <p className="text-xs text-slate-500">New business workspaces created per month</p>
          <div className="mt-4 space-y-2.5">
            {data.tenantGrowth.map((g) => (
              <div key={g.month} className="flex items-center gap-3 text-xs">
                <span className="w-20 font-medium text-slate-600">{g.month}</span>
                <div className="h-2.5 flex-1 overflow-hidden rounded bg-slate-100">
                  <div
                    className="h-full rounded bg-[#0D1A33]"
                    style={{ width: `${Math.min(100, g.newTenants * 25)}%` }}
                  />
                </div>
                <span className="w-10 text-right font-semibold text-[#0D1A33] tabular-nums">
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
