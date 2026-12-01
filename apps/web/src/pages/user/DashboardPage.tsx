import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  FileText,
  IndianRupee,
  Mail,
  PackageOpen,
  Plus,
  Users,
} from 'lucide-react';
import { api } from '../../lib/api';
import { LoadingPanel, Money, StatCard, StatusBadge } from '../../components/ui';

interface DashboardResponse {
  range: { from: string; to: string };
  kpis: {
    totalSales: string;
    grossSales: string;
    creditedTotal: string;
    taxTotal: string;
    invoiceCount: number;
    draftCount: number;
    paidAmount: string;
    pendingAmount: string;
    overdueCount: number;
  };
  trends: Array<{ period: string; sales: number; collected: number; invoiceCount: number }>;
  overdueInvoices: Array<{
    id: string;
    invoiceNumber: string | null;
    customerName: string;
    dueDate: string;
    balanceDue: string;
  }>;
  lowStockAlerts: Array<{
    id: string;
    name: string;
    sku: string | null;
    stockQuantity: number;
    lowStockThreshold: number;
  }>;
  recentInvoices: Array<{
    id: string;
    invoiceNumber: string | null;
    customerName: string;
    status: string;
    paymentStatus: string;
    issueDate: string;
    grandTotal: string;
    balanceDue: string;
  }>;
}

export function DashboardPage() {
  const [preset, setPreset] = useState<'6m' | '30d' | 'month'>('6m');
  const [reminderNotice, setReminderNotice] = useState('');

  const getRangeParams = () => {
    const now = new Date();
    const to = now.toISOString().slice(0, 10);
    if (preset === 'month') {
      const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
        .toISOString()
        .slice(0, 10);
      return `from=${from}&to=${to}`;
    }
    if (preset === '30d') {
      const from = new Date(now.getTime() - 30 * 86400_000).toISOString().slice(0, 10);
      return `from=${from}&to=${to}`;
    }
    const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1))
      .toISOString()
      .slice(0, 10);
    return `from=${from}&to=${to}`;
  };

  const { data, isLoading } = useQuery({
    queryKey: ['dashboard', preset],
    queryFn: () => api.get<DashboardResponse>(`/reports/dashboard?${getRangeParams()}`),
  });

  const { data: subData } = useQuery({
    queryKey: ['business-subscription'],
    queryFn: () =>
      api.get<{
        subscription: {
          plan: 'FREE' | 'PAID';
          issuedToday: number;
          dailyLimit: number | null;
          remainingToday: number | null;
        };
        offer: { priceInr: string; durationDays: number };
      }>('/business/subscription'),
  });

  const sendReminder = useMutation({
    mutationFn: (invoiceId: string) => api.post(`/payments/remind/${invoiceId}`),
    onSuccess: () => {
      setReminderNotice('Payment reminder queued in delivery outbox.');
      setTimeout(() => setReminderNotice(''), 4000);
    },
  });

  if (isLoading || !data) {
    return <LoadingPanel label="Loading billing dashboard..." />;
  }

  const maxChartVal = Math.max(
    1,
    ...data.trends.flatMap((t) => [t.sales, t.collected]),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-semibold text-[#0D1A33]">
            Billing overview
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Real-time sales, GST collections, and receivables (drafts excluded from sales totals)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-medium">
            {(
              [
                ['month', 'This Month'],
                ['30d', 'Last 30 Days'],
                ['6m', '6 Months'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setPreset(k)}
                className={`rounded-md px-2.5 py-1 transition-colors ${
                  preset === k ? 'bg-[#0D1A33] text-white font-medium' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <Link
            to="/app/customers"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-[#0D1A33] hover:bg-slate-50 transition-colors"
          >
            <Users className="h-3.5 w-3.5 text-slate-500" /> Customers
          </Link>
          <Link
            to="/app/invoices/new"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF6A2B] px-3.5 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-[#e5581c] transition-colors"
          >
            <Plus className="h-3.5 w-3.5" /> New invoice
          </Link>
        </div>
      </div>

      {subData?.subscription.plan === 'FREE' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs">
          <div className="text-amber-900">
            <strong>Free Plan:</strong> {subData.subscription.issuedToday} / {subData.subscription.dailyLimit} bills issued today.
            {subData.subscription.remainingToday === 0
              ? ' Daily limit reached.'
              : ` ${subData.subscription.remainingToday} remaining today.`}
          </div>
          <Link
            to="/app/settings?tab=subscription"
            className="rounded-lg bg-[#0D1A33] px-3 py-1.5 font-semibold text-white hover:bg-[#16274a]"
          >
            Upgrade to Unlimited (₹{subData.offer.priceInr}/{subData.offer.durationDays}d)
          </Link>
        </div>
      )}

      <AnimatePresence>
        {reminderNotice && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800 shadow-2xs"
          >
            <CheckCircle2 className="h-4 w-4 text-emerald-600" /> {reminderNotice}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Primary KPI Cards */}
      <motion.div
        initial="hidden"
        animate="show"
        variants={{
          hidden: { opacity: 0 },
          show: {
            opacity: 1,
            transition: { staggerChildren: 0.06 },
          },
        }}
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <StatCard
          title="Net sales"
          value={<Money value={data.kpis.totalSales} />}
          subtitle={`Includes ${data.kpis.taxTotal ? `₹${Number(data.kpis.taxTotal).toLocaleString('en-IN')} GST` : 'GST'}`}
          icon={<IndianRupee className="h-4.5 w-4.5 text-[#FF6A2B]" />}
          accent="orange"
        />
        <StatCard
          title="Issued invoices"
          value={data.kpis.invoiceCount}
          subtitle={`${data.kpis.draftCount} saved drafts`}
          icon={<FileText className="h-4.5 w-4.5 text-[#0D1A33]" />}
          accent="navy"
        />
        <StatCard
          title="Payments received"
          value={<Money value={data.kpis.paidAmount} />}
          subtitle="Net of payment reversals"
          icon={<CheckCircle2 className="h-4.5 w-4.5 text-emerald-600" />}
          accent="emerald"
        />
        <StatCard
          title="Pending receivables"
          value={<Money value={data.kpis.pendingAmount} />}
          subtitle={`${data.kpis.overdueCount} overdue invoices`}
          icon={<Clock className="h-4.5 w-4.5 text-rose-600" />}
          accent={data.kpis.overdueCount > 0 ? 'rose' : 'blue'}
        />
      </motion.div>

      {/* Chart + Overdue / Alerts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-7">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#0D1A33]">
                Monthly sales vs collections
              </h2>
              <p className="text-xs text-slate-500">Issued net revenue compared to net receipts</p>
            </div>
            <div className="flex items-center gap-4 text-xs font-medium">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-xs bg-[#0D1A33]" /> Sales
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-xs bg-[#FF6A2B]" /> Collected
              </span>
            </div>
          </div>

          {data.trends.length === 0 ? (
            <div className="py-16 text-center text-xs text-slate-400">
              No issued invoices in this date range yet.
            </div>
          ) : (
            <div className="mt-6 flex h-52 items-end gap-3 overflow-x-auto border-b border-slate-100 pb-2">
              {data.trends.map((t, idx) => {
                const salesH = Math.max(4, Math.round((t.sales / maxChartVal) * 160));
                const colH = Math.max(4, Math.round((t.collected / maxChartVal) * 160));
                return (
                  <div key={t.period} className="flex min-w-14 flex-1 flex-col items-center gap-2">
                    <div className="flex items-end gap-1.5">
                      <motion.div
                        title={`Sales: ₹${t.sales.toLocaleString('en-IN')}`}
                        initial={{ height: 0 }}
                        animate={{ height: `${salesH}px` }}
                        transition={{
                          type: 'spring',
                          bounce: 0.1,
                          duration: 0.4,
                          delay: idx * 0.04,
                        }}
                        className="w-4 rounded-t bg-[#0D1A33]"
                      />
                      <motion.div
                        title={`Collected: ₹${t.collected.toLocaleString('en-IN')}`}
                        initial={{ height: 0 }}
                        animate={{ height: `${colH}px` }}
                        transition={{
                          type: 'spring',
                          bounce: 0.1,
                          duration: 0.4,
                          delay: idx * 0.04 + 0.02,
                        }}
                        className="w-4 rounded-t bg-[#FF6A2B]"
                      />
                    </div>
                    <div className="text-xs font-medium text-slate-500 tabular-nums">{t.period}</div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Overdue & Low Stock */}
        <div className="space-y-6 lg:col-span-5">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-display text-sm font-semibold text-[#0D1A33]">
                <AlertCircle className="h-4 w-4 text-rose-500" />
                Overdue invoices
              </h2>
              <Link
                to="/app/invoices?paymentStatus=OVERDUE"
                className="text-xs font-medium text-[#FF6A2B] hover:underline"
              >
                View all
              </Link>
            </div>
            <div className="mt-3 divide-y divide-slate-100">
              {data.overdueInvoices.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">
                  No overdue invoices.
                </p>
              ) : (
                data.overdueInvoices.map((inv) => (
                  <div key={inv.id} className="flex items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <Link
                        to={`/app/invoices/${inv.id}`}
                        className="text-xs font-semibold text-[#0D1A33] hover:text-[#FF6A2B]"
                      >
                        {inv.invoiceNumber}
                      </Link>
                      <div className="truncate text-xs text-slate-500">
                        {inv.customerName} • Due {new Date(inv.dueDate).toLocaleDateString('en-IN')}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Money value={inv.balanceDue} className="text-xs font-semibold text-rose-600" />
                      <button
                        type="button"
                        onClick={() => sendReminder.mutate(inv.id)}
                        title="Queue payment reminder"
                        className="rounded-md border border-slate-200 p-1.5 text-slate-500 transition-colors hover:border-slate-400 hover:text-slate-700"
                      >
                        <Mail className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {data.lowStockAlerts.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-900">
                <PackageOpen className="h-4 w-4 text-[#FF6A2B]" />
                Low inventory alerts ({data.lowStockAlerts.length})
              </div>
              <div className="mt-2 space-y-1.5">
                {data.lowStockAlerts.map((item) => (
                  <div key={item.id} className="flex justify-between text-xs text-amber-900">
                    <span>{item.name}</span>
                    <span className="font-semibold tabular-nums">
                      {item.stockQuantity} left (min {item.lowStockThreshold})
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Recent Invoices Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <h2 className="font-display text-sm font-semibold text-[#0D1A33]">Recent invoices</h2>
          <Link
            to="/app/invoices"
            className="inline-flex items-center gap-1 text-xs font-medium text-[#FF6A2B] hover:underline"
          >
            All invoices <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/80 text-xs font-medium text-slate-600 border-b border-slate-100">
              <tr>
                <th className="px-6 py-3 font-medium">Number</th>
                <th className="px-6 py-3 font-medium">Customer</th>
                <th className="px-6 py-3 font-medium">Issue date</th>
                <th className="px-6 py-3 font-medium">Status</th>
                <th className="px-6 py-3 text-right font-medium">Total</th>
                <th className="px-6 py-3 text-right font-medium">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.recentInvoices.map((inv) => (
                <tr key={inv.id} className="hover:bg-slate-50/60 transition-colors">
                  <td className="px-6 py-3.5 font-semibold text-[#0D1A33]">
                    <Link to={`/app/invoices/${inv.id}`} className="hover:text-[#FF6A2B]">
                      {inv.invoiceNumber || 'Draft Invoice'}
                    </Link>
                  </td>
                  <td className="px-6 py-3.5 text-slate-700">{inv.customerName}</td>
                  <td className="px-6 py-3.5 text-slate-500 tabular-nums">
                    {new Date(inv.issueDate).toLocaleDateString('en-IN')}
                  </td>
                  <td className="px-6 py-3.5">
                    <div className="flex items-center gap-1.5">
                      <StatusBadge status={inv.status} />
                      {inv.status === 'ISSUED' && <StatusBadge status={inv.paymentStatus} />}
                    </div>
                  </td>
                  <td className="px-6 py-3.5 text-right font-medium text-[#0D1A33]">
                    <Money value={inv.grandTotal} />
                  </td>
                  <td className="px-6 py-3.5 text-right font-medium text-[#FF6A2B]">
                    <Money value={inv.balanceDue} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
