import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Activity, Building2, CreditCard, HelpCircle, Users } from 'lucide-react';
import { api } from '../../lib/api';
import { LoadingPanel, StatCard } from '../../components/ui';

export function AdminDashboardPage() {
  const { data, isLoading } = useQuery({
    queryKey: ['admin-dashboard'],
    queryFn: () =>
      api.get<{
        kpis: {
          activeBusinesses: number;
          suspendedBusinesses: number;
          activeUsers: number;
          pendingUsers: number;
          openTickets: number;
          escalatedTickets: number;
          pendingSubscriptions: number;
          pendingApprovals: number;
        };
        recentAudits: Array<{
          id: string;
          action: string;
          actorEmail: string | null;
          resourceType: string;
          createdAt: string;
        }>;
      }>('/admin/dashboard'),
  });

  if (isLoading || !data) return <LoadingPanel label="Loading operations dashboard..." />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-semibold text-[#0D1A33]">
            Platform operations dashboard
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Account onboarding health, subscription verification, and support backlog (routine tenant revenue hidden)
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            to="/admin/tickets"
            className="rounded-lg bg-[#FF6A2B] px-3.5 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-[#e5581c] transition-colors"
          >
            Triage tickets ({data.kpis.openTickets + data.kpis.escalatedTickets})
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title="Active businesses"
          value={data.kpis.activeBusinesses}
          subtitle={`${data.kpis.suspendedBusinesses} suspended`}
          icon={<Building2 className="h-4.5 w-4.5 text-[#0D1A33]" />}
          accent="navy"
        />
        <StatCard
          title="Active users"
          value={data.kpis.activeUsers}
          subtitle={`${data.kpis.pendingUsers} pending verification`}
          icon={<Users className="h-4.5 w-4.5 text-[#8FB4E3]" />}
          accent="blue"
        />
        <StatCard
          title="Ticket backlog"
          value={data.kpis.openTickets}
          subtitle={`${data.kpis.escalatedTickets} escalated to Super Admin`}
          icon={<HelpCircle className="h-4.5 w-4.5 text-[#FF6A2B]" />}
          accent="orange"
        />
        <StatCard
          title="Pending subscriptions"
          value={data.kpis.pendingSubscriptions}
          subtitle={`${data.kpis.pendingApprovals} governance requests pending`}
          icon={<CreditCard className="h-4.5 w-4.5 text-emerald-600" />}
          accent={data.kpis.pendingSubscriptions > 0 ? 'orange' : 'emerald'}
        />
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center gap-2 border-b border-slate-100 px-6 py-4">
          <Activity className="h-4 w-4 text-[#FF6A2B]" />
          <h2 className="font-display text-sm font-semibold text-[#0D1A33]">
            Recent operations audit log
          </h2>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50/80 text-xs font-medium text-slate-600 border-b border-slate-100">
            <tr>
              <th className="px-6 py-3 font-medium">Action</th>
              <th className="px-6 py-3 font-medium">Actor</th>
              <th className="px-6 py-3 font-medium">Resource</th>
              <th className="px-6 py-3 text-right font-medium">Timestamp</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.recentAudits.map((ev) => (
              <tr key={ev.id}>
                <td className="px-6 py-3 font-bold text-[#0D1A33]">
                  {ev.action.replace(/_/g, ' ')}
                </td>
                <td className="px-6 py-3 text-slate-600">{ev.actorEmail || '-'}</td>
                <td className="px-6 py-3 text-slate-500">{ev.resourceType}</td>
                <td className="px-6 py-3 text-right text-slate-400">
                  {new Date(ev.createdAt).toLocaleString('en-IN')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
