import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, FileBarChart2, FileSpreadsheet } from 'lucide-react';
import { api } from '../../lib/api';
import { LoadingPanel, Money, PageEnter, StatCard } from '../../components/ui';

interface SalesReportResponse {
  totals: {
    invoiceCount: number;
    grossSales: string;
    netSales: string;
    taxTotal: string;
    creditedTotal: string;
    collectedTotal: string;
    outstandingTotal: string;
  };
  rows: Array<{
    period: string;
    invoiceCount: number;
    taxable: string;
    cgst: string;
    sgst: string;
    igst: string;
    tax: string;
    credited: string;
    totalSales: string;
    collected: string;
  }>;
  hsnSummary: Array<{
    hsnSac: string;
    taxable: string;
    cgst: string;
    sgst: string;
    igst: string;
    total: string;
  }>;
  customerDues: Array<{
    customerId: string;
    customerName: string;
    gstin: string | null;
    invoiceCount: number;
    billed: string;
    paid: string;
    balanceDue: string;
  }>;
}

export function ReportsPage() {
  const now = new Date();
  const defaultFrom = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1))
    .toISOString()
    .slice(0, 10);
  const defaultTo = now.toISOString().slice(0, 10);

  const [granularity, setGranularity] = useState<'monthly' | 'daily'>('monthly');
  const [from, setFrom] = useState(defaultFrom);
  const [to, setTo] = useState(defaultTo);
  const [activeTab, setActiveTab] = useState<'sales' | 'hsn' | 'dues'>('sales');

  const { data, isLoading } = useQuery({
    queryKey: ['sales-report', granularity, from, to],
    queryFn: () =>
      api.get<SalesReportResponse>(
        `/reports/sales?granularity=${granularity}&from=${from}&to=${to}`,
      ),
  });

  return (
    <PageEnter className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-semibold text-[#0D1A33]">
            Sales & GST Reports
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Daily & monthly revenue, GST HSN summary, and customer dues reconciliation
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={`/api/v1/reports/sales/export.csv?from=${from}&to=${to}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0D1A33] hover:bg-slate-50"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-600" /> Export CSV
          </a>
          <a
            href={`/api/v1/reports/sales/export.pdf?from=${from}&to=${to}`}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0D1A33] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#16274a]"
          >
            <Download className="h-4 w-4 text-[#FF6A2B]" /> Export PDF
          </a>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setGranularity('monthly')}
            className={`rounded-lg px-3.5 py-1.5 ${
              granularity === 'monthly' ? 'bg-[#0D1A33] text-white' : 'text-slate-600'
            }`}
          >
            Monthly View
          </button>
          <button
            type="button"
            onClick={() => setGranularity('daily')}
            className={`rounded-lg px-3.5 py-1.5 ${
              granularity === 'daily' ? 'bg-[#0D1A33] text-white' : 'text-slate-600'
            }`}
          >
            Daily View
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="font-semibold text-slate-500">Period:</span>
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="rounded-xl border border-slate-200 px-3 py-1.5"
          />
          <span className="text-slate-400">to</span>
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="rounded-xl border border-slate-200 px-3 py-1.5"
          />
        </div>
      </div>

      {isLoading || !data ? (
        <LoadingPanel label="Generating reconciled financial report..." />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              title="Net Sales"
              value={<Money value={data.totals.netSales} />}
              subtitle={`${data.totals.invoiceCount} issued invoices`}
              accent="navy"
              icon={<FileBarChart2 className="h-5 w-5 text-[#0D1A33]" />}
            />
            <StatCard
              title="Total GST"
              value={<Money value={data.totals.taxTotal} />}
              subtitle={`Credits: ₹${data.totals.creditedTotal}`}
              accent="blue"
            />
            <StatCard
              title="Collected"
              value={<Money value={data.totals.collectedTotal} />}
              subtitle="Net of reversals"
              accent="emerald"
            />
            <StatCard
              title="Period Outstanding"
              value={<Money value={data.totals.outstandingTotal} />}
              subtitle="Unpaid from selected period"
              accent="orange"
            />
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <div className="flex border-b border-slate-100 px-4 pt-3">
              {(
                [
                  ['sales', `${granularity === 'daily' ? 'Daily' : 'Monthly'} Sales & Collections`],
                  ['hsn', 'GST HSN / SAC Summary'],
                  ['dues', 'Customer Dues Summary'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setActiveTab(k)}
                  className={`border-b-2 px-4 pb-3 text-xs font-bold transition ${
                    activeTab === k
                      ? 'border-[#FF6A2B] text-[#0D1A33]'
                      : 'border-transparent text-slate-500 hover:text-[#0D1A33]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="overflow-x-auto">
              {activeTab === 'sales' && (
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-5 py-3">Period</th>
                      <th className="px-5 py-3 text-right">Invoices</th>
                      <th className="px-5 py-3 text-right">Taxable</th>
                      <th className="px-5 py-3 text-right">CGST</th>
                      <th className="px-5 py-3 text-right">SGST</th>
                      <th className="px-5 py-3 text-right">IGST</th>
                      <th className="px-5 py-3 text-right">Net Sales</th>
                      <th className="px-5 py-3 text-right">Collected</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.rows.map((r) => (
                      <tr key={r.period} className="hover:bg-slate-50/60">
                        <td className="px-5 py-3 font-bold text-[#0D1A33]">{r.period}</td>
                        <td className="px-5 py-3 text-right tabular-nums">{r.invoiceCount}</td>
                        <td className="px-5 py-3 text-right">
                          <Money value={r.taxable} />
                        </td>
                        <td className="px-5 py-3 text-right">
                          <Money value={r.cgst} />
                        </td>
                        <td className="px-5 py-3 text-right">
                          <Money value={r.sgst} />
                        </td>
                        <td className="px-5 py-3 text-right">
                          <Money value={r.igst} />
                        </td>
                        <td className="px-5 py-3 text-right font-bold text-[#0D1A33]">
                          <Money value={r.totalSales} />
                        </td>
                        <td className="px-5 py-3 text-right font-semibold text-emerald-700">
                          <Money value={r.collected} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {activeTab === 'hsn' && (
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-5 py-3">HSN / SAC Code</th>
                      <th className="px-5 py-3 text-right">Taxable Value</th>
                      <th className="px-5 py-3 text-right">CGST</th>
                      <th className="px-5 py-3 text-right">SGST</th>
                      <th className="px-5 py-3 text-right">IGST</th>
                      <th className="px-5 py-3 text-right">Total Value</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.hsnSummary.map((h) => (
                      <tr key={h.hsnSac}>
                        <td className="px-5 py-3 font-bold text-[#0D1A33]">{h.hsnSac}</td>
                        <td className="px-5 py-3 text-right">
                          <Money value={h.taxable} />
                        </td>
                        <td className="px-5 py-3 text-right">
                          <Money value={h.cgst} />
                        </td>
                        <td className="px-5 py-3 text-right">
                          <Money value={h.sgst} />
                        </td>
                        <td className="px-5 py-3 text-right">
                          <Money value={h.igst} />
                        </td>
                        <td className="px-5 py-3 text-right font-bold text-[#0D1A33]">
                          <Money value={h.total} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {activeTab === 'dues' && (
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-5 py-3">Customer</th>
                      <th className="px-5 py-3">GSTIN</th>
                      <th className="px-5 py-3 text-right">Invoices</th>
                      <th className="px-5 py-3 text-right">Net Billed</th>
                      <th className="px-5 py-3 text-right">Paid</th>
                      <th className="px-5 py-3 text-right">Balance Due</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.customerDues.map((c) => (
                      <tr key={c.customerId}>
                        <td className="px-5 py-3 font-bold text-[#0D1A33]">{c.customerName}</td>
                        <td className="px-5 py-3 text-slate-500">{c.gstin || '-'}</td>
                        <td className="px-5 py-3 text-right tabular-nums">{c.invoiceCount}</td>
                        <td className="px-5 py-3 text-right">
                          <Money value={c.billed} />
                        </td>
                        <td className="px-5 py-3 text-right text-emerald-700">
                          <Money value={c.paid} />
                        </td>
                        <td className="px-5 py-3 text-right font-bold text-[#FF6A2B]">
                          <Money value={c.balanceDue} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </>
      )}
    </PageEnter>
  );
}
