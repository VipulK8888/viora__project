import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatINR } from '@viora/shared';
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  CreditCard,
  Download,
  Edit3,
  FileMinus2,
  Mail,
  MessageCircle,
  Printer,
  RotateCcw,
  Share2,
  Trash2,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { LoadingPanel, Modal, Money, PageEnter, StatusBadge } from '../../components/ui';
import {
  InvoicePreviewDocument,
  type InvoicePreviewData,
} from '../../components/InvoicePreviewDocument';

interface InvoiceDetailResponse {
  invoice: InvoicePreviewData & {
    id: string;
    isOverdue: boolean;
    cancellationReason: string | null;
    payments: Array<{
      id: string;
      amount: string;
      reversedAmount: string;
      paymentDate: string;
      method: string;
      referenceNumber: string | null;
      receipt: { id: string; receiptNumber: string } | null;
      reversals: Array<{ id: string; amount: string; reason: string; createdAt: string }>;
    }>;
    creditNotes: Array<{
      id: string;
      creditNoteNumber: string;
      issueDate: string;
      reason: string;
      grandTotal: string;
    }>;
  };
  businessSettings: {
    invoiceTemplate: 'CLASSIC' | 'MODERN' | 'COMPACT';
    name?: string;
  } | null;
  auditEvents: Array<{
    id: string;
    action: string;
    actorEmail: string | null;
    createdAt: string;
  }>;
}

export function InvoiceDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { auth } = useAuth();
  const canMutate = auth?.activeBusiness?.roleCode !== 'VIEWER';

  const [payModal, setPayModal] = useState(false);
  const [reverseTarget, setReverseTarget] = useState<{ id: string; max: number } | null>(null);
  const [cancelModal, setCancelModal] = useState(false);
  const [creditModal, setCreditModal] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [shareModal, setShareModal] = useState(false);
  const [actionIdemKey, setActionIdemKey] = useState('');
  const [actionError, setActionError] = useState('');
  const [copiedMsg, setCopiedMsg] = useState('');

  const [payForm, setPayForm] = useState({
    amount: '',
    paymentDate: new Date().toISOString().slice(0, 10),
    method: 'UPI' as 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CARD' | 'OTHER',
    referenceNumber: '',
    notes: '',
  });
  const [revForm, setRevForm] = useState({ amount: '', reason: '' });
  const [cancelReason, setCancelReason] = useState('');
  const [creditForm, setCreditForm] = useState({
    reason: '',
    itemName: '',
    quantity: '1',
    unitPrice: '',
    taxRate: '18',
  });

  const { data, isLoading } = useQuery({
    queryKey: ['invoice-detail', id],
    queryFn: () => api.get<InvoiceDetailResponse>(`/invoices/${id}`),
    enabled: Boolean(id),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['invoice-detail', id] });
    qc.invalidateQueries({ queryKey: ['invoices'] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const issueMutation = useMutation({
    mutationFn: (idemKey: string) =>
      api.post(`/invoices/${id}/issue`, {}, { 'Idempotency-Key': idemKey }),
    onSuccess: refresh,
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Issue failed'),
  });

  const deleteDraftMutation = useMutation({
    mutationFn: () => api.delete(`/invoices/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['invoices'] });
      navigate('/app/invoices');
    },
    onError: (err) => {
      setDeleteConfirm(false);
      setActionError(err instanceof Error ? err.message : 'Delete failed');
    },
  });

  const paymentMutation = useMutation({
    mutationFn: (idemKey: string) =>
      api.post('/payments', {
        invoiceId: id,
        amount: Number(payForm.amount),
        paymentDate: payForm.paymentDate,
        method: payForm.method,
        referenceNumber: payForm.referenceNumber || null,
        notes: payForm.notes || null,
        idempotencyKey: idemKey,
      }),
    onSuccess: () => {
      setPayModal(false);
      refresh();
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Payment failed'),
  });

  const reverseMutation = useMutation({
    mutationFn: (idemKey: string) =>
      api.post(`/payments/${reverseTarget!.id}/reverse`, {
        amount: Number(revForm.amount),
        reason: revForm.reason,
        idempotencyKey: idemKey,
      }),
    onSuccess: () => {
      setReverseTarget(null);
      refresh();
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Reversal failed'),
  });

  const cancelMutation = useMutation({
    mutationFn: () => api.post(`/invoices/${id}/cancel`, { reason: cancelReason }),
    onSuccess: () => {
      setCancelModal(false);
      refresh();
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Cancellation failed'),
  });

  const creditMutation = useMutation({
    mutationFn: (idemKey: string) =>
      api.post(`/invoices/${id}/credit-note`, {
        reason: creditForm.reason,
        items: [
          {
            itemName: creditForm.itemName,
            quantity: Number(creditForm.quantity),
            unitPrice: Number(creditForm.unitPrice),
            taxRate: Number(creditForm.taxRate),
          },
        ],
        idempotencyKey: idemKey,
      }),
    onSuccess: () => {
      setCreditModal(false);
      refresh();
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Credit note failed'),
  });

  if (isLoading || !data) {
    return <LoadingPanel label="Loading invoice details..." />;
  }

  const inv = data.invoice;
  const template = data.businessSettings?.invoiceTemplate ?? 'CLASSIC';
  const shareText = `Invoice ${inv.invoiceNumber || 'Draft'} from ${
    auth?.activeBusiness?.name || 'Viora Bills'
  } | Total: ${formatINR(inv.grandTotal)} | Balance Due: ${formatINR(inv.balanceDue)} | Due Date: ${new Date(
    inv.dueDate,
  ).toLocaleDateString('en-IN')}`;

  return (
    <PageEnter className="space-y-6">
      {/* Top Action Bar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/app/invoices')}
            aria-label="Back to invoices"
            className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-xl font-semibold text-[#0D1A33]">
                {inv.invoiceNumber || 'Draft Invoice'}
              </h1>
              <StatusBadge status={inv.status} />
              {inv.status === 'ISSUED' && <StatusBadge status={inv.paymentStatus} />}
              {inv.isOverdue && <StatusBadge status="OVERDUE" />}
            </div>
            <p className="text-xs text-slate-500">
              {inv.customerSnapshotJson?.companyName || inv.customer?.name}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canMutate && inv.status === 'DRAFT' && (
            <>
              <Link
                to={`/app/invoices/${inv.id}/edit`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0D1A33]"
              >
                <Edit3 className="h-3.5 w-3.5" /> Edit Draft
              </Link>
              <button
                type="button"
                disabled={deleteDraftMutation.isPending}
                onClick={() => {
                  setActionError('');
                  setDeleteConfirm(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3.5 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete
              </button>
              <button
                type="button"
                onClick={() => {
                  setActionError('');
                  issueMutation.mutate(crypto.randomUUID());
                }}
                disabled={issueMutation.isPending}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF6A2B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#e5581c] disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {issueMutation.isPending ? 'Issuing...' : 'Issue Invoice'}
              </button>
            </>
          )}

          {canMutate && inv.status === 'ISSUED' && Number(inv.balanceDue) > 0 && (
            <button
              type="button"
              onClick={() => {
                setActionError('');
                setActionIdemKey(crypto.randomUUID());
                setPayForm((f) => ({ ...f, amount: inv.balanceDue }));
                setPayModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF6A2B] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#e5581c]"
            >
              <CreditCard className="h-3.5 w-3.5" /> Record Payment
            </button>
          )}

          <a
            href={`/api/v1/invoices/${inv.id}/pdf?download=1`}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0D1A33] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#16274a]"
          >
            <Download className="h-3.5 w-3.5 text-[#8FB4E3]" /> Download PDF
          </a>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0D1A33]"
          >
            <Printer className="h-3.5 w-3.5" /> Print
          </button>
          <button
            type="button"
            onClick={() => setShareModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#0D1A33]"
          >
            <Share2 className="h-3.5 w-3.5 text-[#FF6A2B]" /> Share
          </button>

          {canMutate && inv.status === 'ISSUED' && (
            <>
              <button
                type="button"
                onClick={() => {
                  setActionError('');
                  setActionIdemKey(crypto.randomUUID());
                  const first = inv.items[0];
                  setCreditForm({
                    reason: '',
                    itemName: first?.itemName || 'Adjustment',
                    quantity: '1',
                    unitPrice: first ? String(Number(first.unitPrice)) : '',
                    taxRate: first ? String(Number(first.taxRate)) : '18',
                  });
                  setCreditModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900"
              >
                <FileMinus2 className="h-3.5 w-3.5" /> Credit Note
              </button>
              {Number(inv.paidTotal) === 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setActionError('');
                    setCancelModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                >
                  <Ban className="h-3.5 w-3.5" /> Cancel
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {actionError && (
        <div className="no-print rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
          {actionError}
        </div>
      )}

      {inv.cancellationReason && (
        <div className="no-print rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800">
          <strong>Cancelled Reason:</strong> {inv.cancellationReason}
        </div>
      )}

      {/* Printable Invoice Preview */}
      <InvoicePreviewDocument
        invoice={inv}
        template={template}
        fallbackBusiness={{
          name: auth?.activeBusiness?.name || 'Business',
          ...(auth?.activeBusiness?.settings || {}),
        }}
      />

      {/* Payments, Credit Notes & Audit History */}
      <div className="no-print grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h3 className="font-display text-base font-bold text-[#0D1A33]">
            Payments & Receipts ({inv.payments.length})
          </h3>
          {inv.payments.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-400">No payments recorded yet.</p>
          ) : (
            <div className="mt-3 divide-y divide-slate-100 text-xs">
              {inv.payments.map((p) => {
                const net = Number(p.amount) - Number(p.reversedAmount);
                return (
                  <div key={p.id} className="flex items-center justify-between gap-2 py-3">
                    <div>
                      <div className="font-bold text-[#0D1A33]">
                        <Money value={p.amount} /> via {p.method}
                        {Number(p.reversedAmount) > 0 && (
                          <span className="ml-2 text-rose-600">
                            (Reversed: <Money value={p.reversedAmount} />)
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {new Date(p.paymentDate).toLocaleDateString('en-IN')}
                        {p.referenceNumber ? ` • Ref: ${p.referenceNumber}` : ''}
                        {p.receipt ? ` • ${p.receipt.receiptNumber}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {p.receipt && (
                        <a
                          href={`/api/v1/payments/${p.id}/receipt/pdf`}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-[#0D1A33] hover:bg-slate-50"
                        >
                          Receipt PDF
                        </a>
                      )}
                      {canMutate && net > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setActionError('');
                            setActionIdemKey(crypto.randomUUID());
                            setRevForm({ amount: net.toFixed(2), reason: '' });
                            setReverseTarget({ id: p.id, max: net });
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50"
                        >
                          <RotateCcw className="h-3 w-3" /> Reverse
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <h3 className="font-display text-base font-bold text-[#0D1A33]">
              Credit Notes ({inv.creditNotes.length})
            </h3>
            {inv.creditNotes.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-400">No credit notes issued.</p>
            ) : (
              <div className="mt-2 divide-y divide-slate-100 text-xs">
                {inv.creditNotes.map((cn) => (
                  <div key={cn.id} className="flex justify-between py-2.5">
                    <div>
                      <div className="font-bold text-[#0D1A33]">{cn.creditNoteNumber}</div>
                      <div className="text-[11px] text-slate-500">{cn.reason}</div>
                    </div>
                    <div className="font-bold text-amber-700">
                      - <Money value={cn.grandTotal} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <h3 className="font-display text-base font-bold text-[#0D1A33]">Audit Timeline</h3>
            <div className="mt-3 space-y-2 text-xs">
              {data.auditEvents.map((ev) => (
                <div key={ev.id} className="flex justify-between text-slate-600">
                  <span>
                    <strong className="text-[#0D1A33]">{ev.action.replace(/_/g, ' ')}</strong> by{' '}
                    {ev.actorEmail || 'System'}
                  </span>
                  <span className="text-[11px] text-slate-400">
                    {new Date(ev.createdAt).toLocaleString('en-IN')}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Record Payment Modal */}
      <Modal
        open={payModal}
        onClose={() => setPayModal(false)}
        title="Record Received Payment"
        subtitle={`Outstanding Balance: ${formatINR(inv.balanceDue)}`}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            paymentMutation.mutate(actionIdemKey || crypto.randomUUID());
          }}
          className="space-y-3.5"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="detail-pay-amount" className="block text-xs font-semibold text-slate-700">
                Amount (₹) *
              </label>
              <input
                id="detail-pay-amount"
                type="number"
                step="0.01"
                min="0.01"
                max={Number(inv.balanceDue)}
                required
                value={payForm.amount}
                onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="detail-pay-date" className="block text-xs font-semibold text-slate-700">
                Payment Date *
              </label>
              <input
                id="detail-pay-date"
                type="date"
                required
                value={payForm.paymentDate}
                onChange={(e) => setPayForm({ ...payForm, paymentDate: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="detail-pay-method" className="block text-xs font-semibold text-slate-700">
                Method *
              </label>
              <select
                id="detail-pay-method"
                value={payForm.method}
                onChange={(e) =>
                  setPayForm({
                    ...payForm,
                    method: e.target.value as 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CARD' | 'OTHER',
                  })
                }
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="UPI">UPI</option>
                <option value="BANK_TRANSFER">Bank Transfer / NEFT / RTGS</option>
                <option value="CASH">Cash</option>
                <option value="CARD">Card</option>
                <option value="OTHER">Other</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="detail-pay-reference"
                className="block text-xs font-semibold text-slate-700"
              >
                Reference / UTR
              </label>
              <input
                id="detail-pay-reference"
                type="text"
                value={payForm.referenceNumber}
                onChange={(e) => setPayForm({ ...payForm, referenceNumber: e.target.value })}
                placeholder="UTR / Cheque / Txn ID"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          {actionError && <p className="text-xs text-rose-600">{actionError}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setPayModal(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={paymentMutation.isPending}
              className="rounded-lg bg-[#FF6A2B] px-5 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {paymentMutation.isPending ? 'Recording...' : 'Record & Generate Receipt'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Reverse Payment Modal */}
      <Modal
        open={Boolean(reverseTarget)}
        onClose={() => setReverseTarget(null)}
        title="Reverse Payment"
        subtitle="Audit reason is mandatory; invoice balance recalculates automatically"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            reverseMutation.mutate(actionIdemKey || crypto.randomUUID());
          }}
          className="space-y-3"
        >
          <div>
            <label
              htmlFor="detail-rev-amount"
              className="block text-xs font-semibold text-slate-700"
            >
              Reversal Amount (max ₹{reverseTarget?.max.toFixed(2)})
            </label>
            <input
              id="detail-rev-amount"
              type="number"
              step="0.01"
              min="0.01"
              max={reverseTarget?.max}
              required
              value={revForm.amount}
              onChange={(e) => setRevForm({ ...revForm, amount: e.target.value })}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor="detail-rev-reason"
              className="block text-xs font-semibold text-slate-700"
            >
              Mandatory Reason *
            </label>
            <textarea
              id="detail-rev-reason"
              rows={3}
              required
              minLength={5}
              value={revForm.reason}
              onChange={(e) => setRevForm({ ...revForm, reason: e.target.value })}
              placeholder="e.g. Cheque bounced or wrong invoice allocation"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          {actionError && <p className="text-xs text-rose-600">{actionError}</p>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setReverseTarget(null)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={reverseMutation.isPending}
              className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {reverseMutation.isPending ? 'Reversing...' : 'Confirm Reversal'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Credit Note Modal */}
      <Modal
        open={creditModal}
        onClose={() => setCreditModal(false)}
        title="Issue Credit Note"
        subtitle="Reduces invoice net receivables with full GST reversal traceability"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            creditMutation.mutate(actionIdemKey || crypto.randomUUID());
          }}
          className="space-y-3"
        >
          <div>
            <label htmlFor="credit-reason" className="block text-xs font-semibold text-slate-700">
              Reason *
            </label>
            <input
              id="credit-reason"
              type="text"
              required
              minLength={5}
              value={creditForm.reason}
              onChange={(e) => setCreditForm({ ...creditForm, reason: e.target.value })}
              placeholder="e.g. Returned items or post-sale discount"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="credit-item-name" className="block text-xs font-semibold text-slate-700">
              Item Description *
            </label>
            <input
              id="credit-item-name"
              type="text"
              required
              value={creditForm.itemName}
              onChange={(e) => setCreditForm({ ...creditForm, itemName: e.target.value })}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="credit-qty" className="block text-xs font-semibold text-slate-700">
                Qty
              </label>
              <input
                id="credit-qty"
                type="number"
                step="0.001"
                min="0.001"
                required
                value={creditForm.quantity}
                onChange={(e) => setCreditForm({ ...creditForm, quantity: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="credit-rate" className="block text-xs font-semibold text-slate-700">
                Rate (₹)
              </label>
              <input
                id="credit-rate"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={creditForm.unitPrice}
                onChange={(e) => setCreditForm({ ...creditForm, unitPrice: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="credit-tax-rate" className="block text-xs font-semibold text-slate-700">
                GST %
              </label>
              <input
                id="credit-tax-rate"
                type="number"
                min="0"
                max="100"
                value={creditForm.taxRate}
                onChange={(e) => setCreditForm({ ...creditForm, taxRate: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          {actionError && <p className="text-xs text-rose-600">{actionError}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreditModal(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creditMutation.isPending}
              className="rounded-lg bg-[#0D1A33] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {creditMutation.isPending ? 'Issuing...' : 'Issue Credit Note'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Cancel Invoice Modal */}
      <Modal
        open={cancelModal}
        onClose={() => setCancelModal(false)}
        title="Cancel Issued Invoice"
        subtitle="Cancelled invoices stay archived in audit logs and are excluded from sales"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            cancelMutation.mutate();
          }}
          className="space-y-3"
        >
          <textarea
            rows={3}
            required
            minLength={5}
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="Provide reason for cancelling this issued invoice..."
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          {actionError && <p className="text-xs text-rose-600">{actionError}</p>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCancelModal(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm"
            >
              Keep Invoice
            </button>
            <button
              type="submit"
              disabled={cancelMutation.isPending}
              className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {cancelMutation.isPending ? 'Cancelling...' : 'Confirm Cancel'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Share Modal */}
      <Modal
        open={shareModal}
        onClose={() => setShareModal(false)}
        title="Share Invoice"
        subtitle="Download PDF or share payment details via WhatsApp / Email"
      >
        <div className="space-y-3 text-xs">
          <div className="rounded-xl bg-slate-50 p-3 text-slate-700">{shareText}</div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <a
              href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 font-semibold text-white hover:bg-emerald-700"
            >
              <MessageCircle className="h-4 w-4" /> Share via WhatsApp
            </a>
            <a
              href={`mailto:${inv.customer?.email || ''}?subject=${encodeURIComponent(
                `Invoice ${inv.invoiceNumber || ''} from ${auth?.activeBusiness?.name || ''}`,
              )}&body=${encodeURIComponent(shareText)}`}
              className="flex items-center justify-center gap-2 rounded-xl bg-[#0D1A33] px-4 py-2.5 font-semibold text-white"
            >
              <Mail className="h-4 w-4" /> Share via Email
            </a>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard
                  .writeText(shareText)
                  .then(() => {
                    setCopiedMsg('Summary copied!');
                    setTimeout(() => setCopiedMsg(''), 2500);
                  })
                  .catch(() => {
                    setCopiedMsg('Could not copy automatically.');
                    setTimeout(() => setCopiedMsg(''), 2500);
                  });
              }}
              className="flex-1 rounded-xl border border-slate-300 py-2 font-semibold text-[#0D1A33]"
            >
              Copy Summary
            </button>
            <a
              href={`/api/v1/invoices/${inv.id}/pdf?download=1`}
              className="flex-1 rounded-xl bg-[#FF6A2B] py-2 text-center font-semibold text-white"
            >
              Download PDF File
            </a>
          </div>
          {copiedMsg && <p className="text-center font-semibold text-emerald-700">{copiedMsg}</p>}
        </div>
      </Modal>

      {/* Delete Draft Confirmation Modal */}
      <Modal
        open={deleteConfirm}
        onClose={() => setDeleteConfirm(false)}
        title="Delete Draft Invoice"
        subtitle="This permanently removes the draft invoice. Issued invoices cannot be deleted."
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Are you sure you want to delete this draft invoice? This action cannot be undone.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteConfirm(false)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700"
            >
              Keep Draft
            </button>
            <button
              type="button"
              disabled={deleteDraftMutation.isPending}
              onClick={() => deleteDraftMutation.mutate()}
              className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
            >
              {deleteDraftMutation.isPending ? 'Deleting...' : 'Delete Draft'}
            </button>
          </div>
        </div>
      </Modal>
    </PageEnter>
  );
}
