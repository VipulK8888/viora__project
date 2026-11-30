import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CreditCard, Download, RotateCcw } from 'lucide-react';
import { api } from '../../lib/api';
import {
  EmptyState,
  LoadingPanel,
  Modal,
  Money,
  PageEnter,
  PaginationBar,
  SearchInput,
  StatusBadge,
} from '../../components/ui';

interface PaymentRow {
  id: string;
  amount: string;
  reversedAmount: string;
  netAmount: string;
  paymentDate: string;
  method: string;
  referenceNumber: string | null;
  invoice: {
    id: string;
    invoiceNumber: string | null;
    customer: { name: string; companyName: string | null };
  };
  receipt: { id: string; receiptNumber: string } | null;
}

export function PaymentsPage() {
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [method, setMethod] = useState('');
  const [page, setPage] = useState(1);
  const [reverseTarget, setReverseTarget] = useState<{ id: string; max: number; idempotencyKey: string } | null>(null);
  const [revAmount, setRevAmount] = useState('');
  const [revReason, setRevReason] = useState('');
  const [error, setError] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['payments', q, method, page],
    queryFn: () =>
      api.get<{
        items: PaymentRow[];
        pagination: { page: number; totalPages: number; total: number };
      }>(`/payments?q=${encodeURIComponent(q)}&method=${method}&page=${page}&pageSize=15`),
  });

  const reverseMutation = useMutation({
    mutationFn: () =>
      api.post(`/payments/${reverseTarget!.id}/reverse`, {
        amount: Number(revAmount),
        reason: revReason,
        idempotencyKey: reverseTarget!.idempotencyKey,
      }),
    onSuccess: () => {
      setReverseTarget(null);
      qc.invalidateQueries({ queryKey: ['payments'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Reversal failed'),
  });

  return (
    <PageEnter className="space-y-5">
      <div>
        <h1 className="font-display text-xl font-semibold text-[#0D1A33]">
          Payments & Receipts
        </h1>
        <p className="mt-0.5 text-xs text-slate-500">
          Track recorded collections, download payment receipts, and reverse erroneous entries safely
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3.5">
        <SearchInput
          value={q}
          onChange={(v) => {
            setQ(v);
            setPage(1);
          }}
          placeholder="Search by invoice #, customer, or UTR reference..."
        />
        <select
          value={method}
          onChange={(e) => {
            setMethod(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold focus:border-[#0D1A33] focus:outline-none focus:ring-2 focus:ring-[#0D1A33]/10"
        >
          <option value="">All Methods</option>
          <option value="UPI">UPI</option>
          <option value="BANK_TRANSFER">Bank Transfer</option>
          <option value="CASH">Cash</option>
          <option value="CARD">Card</option>
          <option value="OTHER">Other</option>
        </select>
      </div>

      {isLoading ? (
        <LoadingPanel label="Loading payment ledger..." />
      ) : !data?.items.length ? (
        <EmptyState
          title="No payments recorded yet"
          description="Open any issued invoice to record a cash, UPI, bank, or card payment."
          icon={<CreditCard className="h-6 w-6" />}
          action={
            <Link
              to="/app/invoices"
              className="rounded-xl bg-[#0D1A33] px-4 py-2 text-xs font-semibold text-white"
            >
              Browse Invoices
            </Link>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Date & Receipt</th>
                  <th className="px-5 py-3">Invoice</th>
                  <th className="px-5 py-3">Customer</th>
                  <th className="px-5 py-3">Method & Ref</th>
                  <th className="px-5 py-3 text-right">Received</th>
                  <th className="px-5 py-3 text-right">Net</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((p) => {
                  const reversible = Number(p.netAmount);
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-[#0D1A33]">
                          {new Date(p.paymentDate).toLocaleDateString('en-IN')}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {p.receipt?.receiptNumber || '-'}
                        </div>
                      </td>
                      <td className="px-5 py-3.5 font-bold text-[#0D1A33]">
                        <Link to={`/app/invoices/${p.invoice.id}`} className="hover:text-[#FF6A2B]">
                          {p.invoice.invoiceNumber}
                        </Link>
                      </td>
                      <td className="px-5 py-3.5 text-slate-700">
                        {p.invoice.customer.companyName || p.invoice.customer.name}
                      </td>
                      <td className="px-5 py-3.5">
                        <StatusBadge status="ISSUED" label={p.method} />
                        {p.referenceNumber && (
                          <div className="mt-1 text-[11px] text-slate-500">{p.referenceNumber}</div>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <Money value={p.amount} />
                        {Number(p.reversedAmount) > 0 && (
                          <div className="text-[11px] text-rose-600">
                            - <Money value={p.reversedAmount} /> rev
                          </div>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right font-bold text-emerald-700">
                        <Money value={p.netAmount} />
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          {p.receipt && (
                            <a
                              href={`/api/v1/payments/${p.id}/receipt/pdf`}
                              target="_blank"
                              rel="noreferrer"
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-[#0D1A33]"
                              title="Download Receipt PDF"
                            >
                              <Download className="h-4 w-4" />
                            </a>
                          )}
                          {reversible > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setError('');
                                setRevAmount(reversible.toFixed(2));
                                setRevReason('');
                                setReverseTarget({
                                  id: p.id,
                                  max: reversible,
                                  idempotencyKey: crypto.randomUUID(),
                                });
                              }}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                              title="Reverse Payment"
                            >
                              <RotateCcw className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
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

      <Modal
        open={Boolean(reverseTarget)}
        onClose={() => setReverseTarget(null)}
        title="Reverse Payment"
        subtitle="Audit reason is required; invoice balance recalculates automatically"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            reverseMutation.mutate();
          }}
          className="space-y-3"
        >
          <div>
            <label
              htmlFor="payment-reverse-amount"
              className="block text-xs font-semibold text-slate-700"
            >
              Reversal Amount (max ₹{reverseTarget?.max.toFixed(2)})
            </label>
            <input
              id="payment-reverse-amount"
              type="number"
              step="0.01"
              min="0.01"
              max={reverseTarget?.max}
              required
              value={revAmount}
              onChange={(e) => setRevAmount(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor="payment-reverse-reason"
              className="block text-xs font-semibold text-slate-700"
            >
              Reason *
            </label>
            <textarea
              id="payment-reverse-reason"
              rows={3}
              required
              minLength={5}
              value={revReason}
              onChange={(e) => setRevReason(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          {error && <p className="text-xs text-rose-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setReverseTarget(null)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={reverseMutation.isPending}
              className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
            >
              {reverseMutation.isPending ? 'Reversing...' : 'Confirm Reversal'}
            </button>
          </div>
        </form>
      </Modal>
    </PageEnter>
  );
}
