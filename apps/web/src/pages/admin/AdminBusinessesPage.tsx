import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, KeyRound, Search, ShieldAlert } from 'lucide-react';
import { api } from '../../lib/api';
import { LoadingPanel, Modal, Money, PageEnter, StatusBadge } from '../../components/ui';

interface AdminBusinessRow {
  id: string;
  name: string;
  slug: string;
  status: string;
  createdAt: string;
  owner: { id: string; name: string; email: string; status: string };
  settings: { gstEnabled: boolean; state: string; city: string | null; invoicePrefix: string } | null;
  _count: { memberships: number; tickets: number };
}

export function AdminBusinessesPage() {
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reqModal, setReqModal] = useState<{
    businessId: string;
    type: 'SUSPENSION' | 'REACTIVATION' | 'SENSITIVE_SUPPORT_ACCESS';
  } | null>(null);
  const [reason, setReason] = useState('');
  const [durationMinutes, setDurationMinutes] = useState('60');
  const [notice, setNotice] = useState('');
  const [errNotice, setErrNotice] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['admin-businesses', q, statusFilter],
    queryFn: () =>
      api.get<{ businesses: AdminBusinessRow[] }>(
        `/admin/businesses?q=${encodeURIComponent(q)}&status=${statusFilter}`,
      ),
  });

  const { data: detailData } = useQuery({
    queryKey: ['admin-business-detail', selectedId],
    queryFn: () =>
      api.get<{
        business: AdminBusinessRow & {
          memberships: Array<{
            id: string;
            status: string;
            user: { id: string; name: string; email: string; status: string };
            role: { code: string; name: string };
          }>;
        };
        hasApprovedSupportAccess: boolean;
        supportAccessExpiresAt: string | null;
      }>(`/admin/businesses/${selectedId}`),
    enabled: Boolean(selectedId),
  });

  const { data: diagData } = useQuery({
    queryKey: ['admin-diagnostic', selectedId],
    queryFn: () =>
      api.get<{
        accessGrantId: string;
        expiresAt: string;
        recentInvoices: Array<{
          id: string;
          invoiceNumber: string | null;
          status: string;
          paymentStatus: string;
          grandTotal: string;
        }>;
      }>(`/admin/businesses/${selectedId}/diagnostic-context`),
    enabled: Boolean(selectedId && detailData?.hasApprovedSupportAccess),
  });

  const submitAccessReq = useMutation({
    mutationFn: () =>
      api.post('/admin/access-requests', {
        businessId: reqModal!.businessId,
        type: reqModal!.type,
        reason,
        durationMinutes:
          reqModal!.type === 'SENSITIVE_SUPPORT_ACCESS' ? Number(durationMinutes) : undefined,
      }),
    onSuccess: () => {
      setErrNotice('');
      setReqModal(null);
      setReason('');
      setNotice('Governance request submitted for Super Admin approval.');
      setTimeout(() => setNotice(''), 4000);
      qc.invalidateQueries({ queryKey: ['admin-businesses'] });
    },
    onError: (err) => setErrNotice(err instanceof Error ? err.message : 'Request failed'),
  });

  const sendResetMutation = useMutation({
    mutationFn: (userId: string) =>
      api.post<{ message: string }>(`/admin/users/${userId}/send-reset`),
    onSuccess: (res) => {
      setErrNotice('');
      setNotice(res.message);
      setTimeout(() => setNotice(''), 4000);
    },
    onError: (err) => setErrNotice(err instanceof Error ? err.message : 'Failed to send reset'),
  });

  return (
    <PageEnter className="space-y-5">
      <div>
        <h1 className="font-display text-xl font-semibold text-[#0D1A33]">
          Business Metadata Directory
        </h1>
        <p className="mt-0.5 text-sm text-slate-500">
          Inspect business account metadata, assist users with password resets, and submit governance requests
        </p>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      <div className="flex flex-wrap gap-3 rounded-2xl border border-slate-200 bg-white p-3.5">
        <div className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search business name, slug, or owner email..."
            className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold"
        >
          <option value="">All Statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="SUSPENDED">Suspended</option>
          <option value="CLOSED">Closed</option>
        </select>
      </div>

      {isLoading ? (
        <LoadingPanel label="Loading business directory..." />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3">Business</th>
                <th className="px-5 py-3">Owner</th>
                <th className="px-5 py-3">Region / Mode</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3 text-right">Members / Tickets</th>
                <th className="px-5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data?.businesses.map((b) => (
                <tr key={b.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3.5">
                    <div className="font-bold text-[#0D1A33]">{b.name}</div>
                    <div className="text-[11px] text-slate-400">{b.slug}</div>
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="font-semibold text-slate-700">{b.owner.name}</div>
                    <div className="text-[11px] text-slate-400">{b.owner.email}</div>
                  </td>
                  <td className="px-5 py-3.5 text-slate-600">
                    {b.settings?.state} • {b.settings?.gstEnabled ? 'GST' : 'Non-GST'}
                  </td>
                  <td className="px-5 py-3.5">
                    <StatusBadge status={b.status} />
                  </td>
                  <td className="px-5 py-3.5 text-right tabular-nums">
                    {b._count.memberships} staff • {b._count.tickets} tickets
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <button
                      type="button"
                      onClick={() => setSelectedId(b.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 font-semibold text-[#0D1A33] hover:bg-slate-50"
                    >
                      <Eye className="h-3.5 w-3.5" /> Inspect
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Business Metadata Modal */}
      <Modal
        open={Boolean(selectedId)}
        onClose={() => setSelectedId(null)}
        title={detailData?.business.name || 'Business Metadata'}
        subtitle={`Status: ${detailData?.business.status || ''}`}
        maxWidth="max-w-2xl"
      >
        {detailData ? (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap gap-2">
              {detailData.business.status === 'ACTIVE' ? (
                <button
                  type="button"
                  onClick={() =>
                    setReqModal({ businessId: detailData.business.id, type: 'SUSPENSION' })
                  }
                  className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 font-semibold text-rose-700"
                >
                  <ShieldAlert className="h-3.5 w-3.5" /> Request Suspension
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    setReqModal({ businessId: detailData.business.id, type: 'REACTIVATION' })
                  }
                  className="rounded-xl bg-emerald-600 px-3 py-2 font-semibold text-white"
                >
                  Request Reactivation
                </button>
              )}

              {!detailData.hasApprovedSupportAccess && (
                <button
                  type="button"
                  onClick={() =>
                    setReqModal({
                      businessId: detailData.business.id,
                      type: 'SENSITIVE_SUPPORT_ACCESS',
                    })
                  }
                  className="rounded-xl bg-[#0D1A33] px-3 py-2 font-semibold text-white"
                >
                  Request Time-Limited Diagnostic Access
                </button>
              )}
            </div>

            <div>
              <h4 className="font-bold text-[#0D1A33]">Workspace Memberships</h4>
              <div className="mt-2 divide-y divide-slate-100 rounded-xl border border-slate-200">
                {detailData.business.memberships.map((m) => (
                  <div key={m.id} className="flex items-center justify-between px-3 py-2.5">
                    <div>
                      <div className="font-semibold text-[#0D1A33]">
                        {m.user.name} ({m.role.name})
                      </div>
                      <div className="text-[11px] text-slate-500">{m.user.email}</div>
                    </div>
                    <button
                      type="button"
                      disabled={sendResetMutation.isPending}
                      onClick={() => sendResetMutation.mutate(m.user.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-[#0D1A33] hover:bg-slate-50 disabled:opacity-50"
                    >
                      <KeyRound className="h-3 w-3 text-[#FF6A2B]" /> Send Password Reset
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {detailData.hasApprovedSupportAccess && diagData && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                <div className="font-bold text-amber-900">
                  Approved Diagnostic View (Expires{' '}
                  {new Date(diagData.expiresAt).toLocaleTimeString('en-IN')})
                </div>
                <div className="mt-2 space-y-1">
                  {diagData.recentInvoices.map((inv) => (
                    <div key={inv.id} className="flex justify-between">
                      <span>
                        {inv.invoiceNumber || 'Draft'} ({inv.status} / {inv.paymentStatus})
                      </span>
                      <Money value={inv.grandTotal} />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <LoadingPanel label="Loading business metadata..." />
        )}
      </Modal>

      <Modal
        open={Boolean(reqModal)}
        onClose={() => setReqModal(null)}
        title={`Submit ${reqModal?.type.replace(/_/g, ' ')} Request`}
        subtitle="Super Admin review and approval is mandatory"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitAccessReq.mutate();
          }}
          className="space-y-3"
        >
          {reqModal?.type === 'SENSITIVE_SUPPORT_ACCESS' && (
            <div>
              <label
                htmlFor="access-duration-minutes"
                className="block text-xs font-semibold text-slate-700"
              >
                Access Duration (Minutes)
              </label>
              <select
                id="access-duration-minutes"
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="30">30 minutes</option>
                <option value="60">60 minutes</option>
                <option value="120">2 hours</option>
              </select>
            </div>
          )}
          <div>
            <label
              htmlFor="access-request-reason"
              className="block text-xs font-semibold text-slate-700"
            >
              Detailed Reason *
            </label>
            <textarea
              id="access-request-reason"
              rows={3}
              required
              minLength={10}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain ticket reference or compliance reason..."
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          {errNotice && <p className="text-xs text-rose-600">{errNotice}</p>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setReqModal(null)}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitAccessReq.isPending}
              className="rounded-lg bg-[#FF6A2B] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {submitAccessReq.isPending ? 'Submitting...' : 'Submit to Super Admin'}
            </button>
          </div>
        </form>
      </Modal>
    </PageEnter>
  );
}
