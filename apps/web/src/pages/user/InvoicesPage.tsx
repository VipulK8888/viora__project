import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Download, Eye, FileText, Plus, Search } from 'lucide-react';
import { api } from '../../lib/api';
import {
  EmptyState,
  LoadingPanel,
  Money,
  PaginationBar,
  StatusBadge,
} from '../../components/ui';

interface InvoiceListItem {
  id: string;
  invoiceNumber: string | null;
  status: 'DRAFT' | 'ISSUED' | 'CANCELLED';
  paymentStatus: 'UNPAID' | 'PARTIAL' | 'PAID' | 'CANCELLED';
  isOverdue: boolean;
  issueDate: string;
  dueDate: string;
  grandTotal: string;
  paidTotal: string;
  balanceDue: string;
  customer: {
    id: string;
    name: string;
    companyName: string | null;
  };
}

export function InvoicesPage() {
  const [searchParams] = useSearchParams();
  const [q, setQ] = useState('');
  const [filterTab, setFilterTab] = useState<string>(
    searchParams.get('paymentStatus') || 'ALL',
  );
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);

  const buildQueryString = () => {
    const p = new URLSearchParams();
    if (q) p.set('q', q);
    if (fromDate) p.set('from', fromDate);
    if (toDate) p.set('to', toDate);
    if (filterTab === 'DRAFT' || filterTab === 'ISSUED' || filterTab === 'CANCELLED') {
      p.set('status', filterTab);
    } else if (['UNPAID', 'PARTIAL', 'PAID', 'OVERDUE'].includes(filterTab)) {
      p.set('paymentStatus', filterTab);
    }
    p.set('page', String(page));
    p.set('pageSize', '15');
    return p.toString();
  };

  const { data, isLoading } = useQuery({
    queryKey: ['invoices', q, filterTab, fromDate, toDate, page],
    queryFn: () =>
      api.get<{
        items: InvoiceListItem[];
        pagination: { page: number; totalPages: number; total: number };
      }>(`/invoices?${buildQueryString()}`),
  });

  const tabs = [
    ['ALL', 'All'],
    ['DRAFT', 'Drafts'],
    ['ISSUED', 'Issued'],
    ['UNPAID', 'Unpaid'],
    ['PARTIAL', 'Partial'],
    ['OVERDUE', 'Overdue'],
    ['PAID', 'Paid'],
    ['CANCELLED', 'Cancelled'],
  ] as const;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-semibold text-[#0D1A33]">Invoices</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Create GST or non-GST invoices, download PDFs, and track collections
          </p>
        </div>
        <Link
          to="/app/invoices/new"
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF6A2B] px-3.5 py-1.5 text-xs font-medium text-white shadow-xs hover:bg-[#e5581c] transition-colors"
        >
          <Plus className="h-3.5 w-3.5" /> Create invoice
        </Link>
      </div>

      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-64 flex-1">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              placeholder="Search by invoice number or customer name"
              className="w-full rounded-lg border border-slate-200 py-1.5 pl-9 pr-3 text-xs focus:border-[#0D1A33] focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-2 text-xs">
            <input
              type="date"
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
            />
            <span className="text-slate-400">to</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => {
                setToDate(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-1">
          {tabs.map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setFilterTab(key);
                setPage(1);
              }}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                filterTab === key
                  ? 'bg-[#0D1A33] text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <LoadingPanel label="Loading invoices..." />
      ) : !data?.items.length ? (
        <EmptyState
          title="No invoices match your filter"
          description="Create a new invoice or adjust your search criteria."
          icon={<FileText className="h-5 w-5" />}
          action={
            <Link
              to="/app/invoices/new"
              className="rounded-lg bg-[#FF6A2B] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#e5581c] transition-colors"
            >
              Create invoice
            </Link>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50/80 text-xs font-medium text-slate-600 border-b border-slate-100">
                <tr>
                  <th className="px-5 py-3 font-medium">Invoice #</th>
                  <th className="px-5 py-3 font-medium">Customer</th>
                  <th className="px-5 py-3 font-medium">Issue / Due</th>
                  <th className="px-5 py-3 font-medium">Lifecycle & Payment</th>
                  <th className="px-5 py-3 text-right font-medium">Total</th>
                  <th className="px-5 py-3 text-right font-medium">Balance</th>
                  <th className="px-5 py-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5 font-bold text-[#0D1A33]">
                      <Link to={`/app/invoices/${inv.id}`} className="hover:text-[#FF6A2B]">
                        {inv.invoiceNumber || `Draft (${inv.id.slice(0, 6)})`}
                      </Link>
                    </td>
                    <td className="px-5 py-3.5 text-slate-700">
                      {inv.customer.companyName || inv.customer.name}
                    </td>
                    <td className="px-5 py-3.5 text-slate-500">
                      <div>{new Date(inv.issueDate).toLocaleDateString('en-IN')}</div>
                      <div className="text-[11px]">
                        Due: {new Date(inv.dueDate).toLocaleDateString('en-IN')}
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex flex-wrap items-center gap-1">
                        <StatusBadge status={inv.status} />
                        {inv.status === 'ISSUED' && <StatusBadge status={inv.paymentStatus} />}
                        {inv.isOverdue && <StatusBadge status="OVERDUE" />}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-right font-semibold text-[#0D1A33]">
                      <Money value={inv.grandTotal} />
                    </td>
                    <td className="px-5 py-3.5 text-right font-bold text-[#FF6A2B]">
                      <Money value={inv.balanceDue} />
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Link
                          to={`/app/invoices/${inv.id}`}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-[#0D1A33]"
                          title="Open Invoice"
                        >
                          <Eye className="h-4 w-4" />
                        </Link>
                        <a
                          href={`/api/v1/invoices/${inv.id}/pdf?download=1`}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-[#FF6A2B]"
                          title="Download PDF"
                        >
                          <Download className="h-4 w-4" />
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationBar
            page={data.pagination.page}
            totalPages={data.pagination.totalPages}
            total={data.pagination.total}
            onPageChange={setPage}
          />
        </div>
      )}
    </div>
  );
}
