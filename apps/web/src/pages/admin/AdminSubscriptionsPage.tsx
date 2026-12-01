import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, X } from 'lucide-react';
import { api } from '../../lib/api';
import { LoadingPanel, Modal, Money, PageEnter, StatusBadge } from '../../components/ui';

interface SubscriptionPaymentRow {
  id: string;
  amount: string;
  durationDays: number;
  utrReference: string;
  notes: string | null;
  status: 'PENDING' | 'VERIFIED' | 'REJECTED';
  reviewNote: string | null;
  createdAt: string;
  business: {
    id: string;
    name: string;
    subscriptionPlan: 'FREE' | 'PAID';
    subscriptionExpiresAt: string | null;
    owner: { name: string; email: string };
  };
}

export function AdminSubscriptionsPage() {
  const qc = useQueryClient();
  const [statusFilter, setStatusFilter] = useState('PENDING');
  const [reviewTarget, setReviewTarget] = useState<{
    row: SubscriptionPaymentRow;
    decision: 'VERIFIED' | 'REJECTED';
  } | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [errNotice, setErrNotice] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['admin-subscriptions', statusFilter],
    queryFn: () =>
      api.get<{ payments: SubscriptionPaymentRow[] }>(
        `/admin/subscriptions?status=${encodeURIComponent(statusFilter)}`,
      ),
  });

  const reviewMutation = useMutation({
    mutationFn: () =>
      api.post(`/admin/subscriptions/${reviewTarget!.row.id}/review`, {
        decision: reviewTarget!.decision,
        reviewNote,
      }),
    onSuccess: () => {
      setErrNotice('');
      setReviewTarget(null);
      setReviewNote('');
      qc.invalidateQueries({ queryKey: ['admin-subscriptions'] });
    },
    onError: (err) => setErrNotice(err instanceof Error ? err.message : 'Review failed'),
  });

  return (
    <PageEnter className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-semibold text-[#0D1A33]">
            Subscription Payment Verification
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Verify whether user subscription payments (UTR) have been received to activate Paid plans
          </p>
        </div>

        <select
          aria-label="Filter subscription payments"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#0D1A33]"
        >
          <option value="PENDING">Pending Verification</option>
          <option value="VERIFIED">Verified</option>
          <option value="REJECTED">Rejected</option>
          <option value="">All Requests</option>
        </select>
      </div>

      {errNotice && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700">
          {errNotice}
        </div>
      )}

      {isLoading ? (
        <LoadingPanel label="Loading subscription payment requests..." />
      ) : !data?.payments.length ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          No subscription payment requests found for this filter.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3">Business & Owner</th>
                <th className="px-5 py-3">UTR / Reference</th>
                <th className="px-5 py-3">Amount & Duration</th>
                <th className="px-5 py-3">Plan Status</th>
                <th className="px-5 py-3">Payment Status</th>
                <th className="px-5 py-3 text-right">Check Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.payments.map((p) => (
                <tr key={p.id}>
                  <td className="px-5 py-3.5">
                    <div className="font-bold text-[#0D1A33]">{p.business.name}</div>
                    <div className="text-[11px] text-slate-500">{p.business.owner.email}</div>
                  </td>
                  <td className="px-5 py-3.5 font-mono font-semibold text-[#0D1A33]">
                    {p.utrReference}
                    {p.notes && <div className="font-sans text-[11px] font-normal text-slate-500">{p.notes}</div>}
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="font-semibold text-[#0D1A33]">
                      <Money value={p.amount} />
                    </div>
                    <div className="text-[11px] text-slate-500">{p.durationDays} days</div>
                  </td>
                  <td className="px-5 py-3.5">
                    <StatusBadge
                      status={p.business.subscriptionPlan === 'PAID' ? 'APPROVED' : 'DRAFT'}
                      label={p.business.subscriptionPlan}
                    />
                  </td>
                  <td className="px-5 py-3.5">
                    <StatusBadge
                      status={p.status === 'VERIFIED' ? 'APPROVED' : p.status}
                      label={p.status}
                    />
                    {p.reviewNote && (
                      <div className="mt-1 text-[11px] text-slate-500">{p.reviewNote}</div>
                    )}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    {p.status === 'PENDING' ? (
                      <div className="inline-flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setErrNotice('');
                            setReviewNote('Payment received in bank/UPI statement');
                            setReviewTarget({ row: p, decision: 'VERIFIED' });
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-700"
                        >
                          <Check className="h-3.5 w-3.5" /> Received
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setErrNotice('');
                            setReviewNote('');
                            setReviewTarget({ row: p, decision: 'REJECTED' });
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1.5 font-semibold text-white hover:bg-rose-700"
                        >
                          <X className="h-3.5 w-3.5" /> Not Received
                        </button>
                      </div>
                    ) : (
                      <span className="text-[11px] text-slate-400">Reviewed</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={Boolean(reviewTarget)}
        onClose={() => setReviewTarget(null)}
        title={
          reviewTarget?.decision === 'VERIFIED'
            ? 'Confirm Subscription Payment Received'
            : 'Mark Subscription Payment Not Received'
        }
        subtitle={`${reviewTarget?.row.business.name || ''} • UTR: ${reviewTarget?.row.utrReference || ''}`}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            reviewMutation.mutate();
          }}
          className="space-y-3"
        >
          <textarea
            rows={3}
            required
            minLength={3}
            value={reviewNote}
            onChange={(e) => setReviewNote(e.target.value)}
            placeholder="Enter bank/UPI verification note..."
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          {errNotice && <p className="text-xs text-rose-600">{errNotice}</p>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setReviewTarget(null)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={reviewMutation.isPending}
              className={`rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 ${
                reviewTarget?.decision === 'VERIFIED' ? 'bg-emerald-600' : 'bg-rose-600'
              }`}
            >
              {reviewMutation.isPending ? 'Saving...' : 'Confirm Decision'}
            </button>
          </div>
        </form>
      </Modal>
    </PageEnter>
  );
}
