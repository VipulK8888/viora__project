import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, ShieldAlert, X } from 'lucide-react';
import { api } from '../../lib/api';
import { LoadingPanel, Modal, PageEnter, StatusBadge } from '../../components/ui';

export function SuperAdminApprovalsPage() {
  const qc = useQueryClient();
  const [decisionTarget, setDecisionTarget] = useState<{
    id: string;
    decision: 'APPROVE' | 'REJECT';
    label: string;
  } | null>(null);
  const [decisionNote, setDecisionNote] = useState('');
  const [privacyTarget, setPrivacyTarget] = useState<{ id: string; type: string } | null>(null);
  const [privacyStatus, setPrivacyStatus] = useState<'COMPLETED' | 'REJECTED'>('COMPLETED');
  const [privacyNote, setPrivacyNote] = useState('');
  const [errNotice, setErrNotice] = useState('');

  const { data: reqData, isLoading } = useQuery({
    queryKey: ['superadmin-access-requests'],
    queryFn: () =>
      api.get<{
        requests: Array<{
          id: string;
          type: string;
          reason: string;
          status: string;
          durationMinutes: number | null;
          expiresAt: string | null;
          decisionNote: string | null;
          createdAt: string;
          business: { id: string; name: string; status: string };
          requestedByAdmin: { name: string; email: string };
        }>;
      }>('/superadmin/access-requests'),
  });

  const { data: privacyData } = useQuery({
    queryKey: ['superadmin-privacy-requests'],
    queryFn: () =>
      api.get<{
        requests: Array<{
          id: string;
          type: string;
          reason: string;
          status: string;
          createdAt: string;
          business: { name: string };
          requestedBy: { name: string; email: string };
        }>;
      }>('/superadmin/privacy-requests'),
  });

  const decideMutation = useMutation({
    mutationFn: () =>
      api.post(`/superadmin/access-requests/${decisionTarget!.id}/decide`, {
        decision: decisionTarget!.decision,
        decisionNote,
      }),
    onSuccess: () => {
      setErrNotice('');
      setDecisionTarget(null);
      setDecisionNote('');
      qc.invalidateQueries({ queryKey: ['superadmin-access-requests'] });
      qc.invalidateQueries({ queryKey: ['superadmin-dashboard'] });
    },
    onError: (err) => setErrNotice(err instanceof Error ? err.message : 'Decision failed'),
  });

  const revokeMutation = useMutation({
    mutationFn: (id: string) => api.post(`/superadmin/access-requests/${id}/revoke`),
    onSuccess: () => {
      setErrNotice('');
      qc.invalidateQueries({ queryKey: ['superadmin-access-requests'] });
    },
    onError: (err) => setErrNotice(err instanceof Error ? err.message : 'Revoke failed'),
  });

  const processPrivacyMutation = useMutation({
    mutationFn: () =>
      api.post(`/superadmin/privacy-requests/${privacyTarget!.id}/process`, {
        status: privacyStatus,
        resolutionNote: privacyNote,
      }),
    onSuccess: () => {
      setErrNotice('');
      setPrivacyTarget(null);
      setPrivacyNote('');
      qc.invalidateQueries({ queryKey: ['superadmin-privacy-requests'] });
    },
    onError: (err) => setErrNotice(err instanceof Error ? err.message : 'Privacy processing failed'),
  });

  if (isLoading) return <LoadingPanel label="Loading governance requests..." />;

  return (
    <PageEnter className="space-y-6">
      <div>
        <h1 className="font-display text-xl font-semibold text-[#0D1A33]">
          Governance Approvals & Privacy Queue
        </h1>
        <p className="mt-0.5 text-sm text-slate-500">
          Approve or reject suspension requests, time-limited support access, and GDPR/DPDP export requests
        </p>
      </div>
      {errNotice && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700">
          {errNotice}
        </div>
      )}

      {/* Access / Suspension Queue */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex items-center gap-2 border-b border-slate-100 px-6 py-4">
          <ShieldAlert className="h-4 w-4 text-[#FF6A2B]" />
          <h2 className="font-display text-base font-bold text-[#0D1A33]">
            Admin Escalations & Access Requests
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3">Request Type</th>
                <th className="px-5 py-3">Business</th>
                <th className="px-5 py-3">Requested By</th>
                <th className="px-5 py-3">Reason</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3 text-right">Decision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reqData?.requests.map((r) => (
                <tr key={r.id}>
                  <td className="px-5 py-3.5 font-bold text-[#0D1A33]">
                    {r.type.replace(/_/g, ' ')}
                    {r.durationMinutes && (
                      <div className="text-[11px] font-normal text-slate-500">
                        {r.durationMinutes} min window
                      </div>
                    )}
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="font-semibold text-[#0D1A33]">{r.business.name}</div>
                    <StatusBadge status={r.business.status} />
                  </td>
                  <td className="px-5 py-3.5 text-slate-600">{r.requestedByAdmin.email}</td>
                  <td className="max-w-xs px-5 py-3.5 text-slate-600">{r.reason}</td>
                  <td className="px-5 py-3.5">
                    <StatusBadge status={r.status} />
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    {r.status === 'PENDING' ? (
                      <div className="inline-flex gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setDecisionTarget({
                              id: r.id,
                              decision: 'APPROVE',
                              label: `${r.type} for ${r.business.name}`,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 font-semibold text-white"
                        >
                          <Check className="h-3.5 w-3.5" /> Approve
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setDecisionTarget({
                              id: r.id,
                              decision: 'REJECT',
                              label: `${r.type} for ${r.business.name}`,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1.5 font-semibold text-white"
                        >
                          <X className="h-3.5 w-3.5" /> Reject
                        </button>
                      </div>
                    ) : r.status === 'APPROVED' && r.type === 'SENSITIVE_SUPPORT_ACCESS' ? (
                      <button
                        type="button"
                        onClick={() => revokeMutation.mutate(r.id)}
                        className="rounded-lg border border-rose-200 px-2.5 py-1 text-[11px] font-semibold text-rose-600"
                      >
                        Revoke Early
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-400">{r.decisionNote || '-'}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Privacy Requests */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-100 px-6 py-4">
          <h2 className="font-display text-base font-bold text-[#0D1A33]">
            Tenant Privacy & Data Export Requests
          </h2>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-5 py-3">Type</th>
              <th className="px-5 py-3">Business & Owner</th>
              <th className="px-5 py-3">Reason</th>
              <th className="px-5 py-3">Status</th>
              <th className="px-5 py-3 text-right">Process</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {privacyData?.requests.map((p) => (
              <tr key={p.id}>
                <td className="px-5 py-3.5 font-bold text-[#0D1A33]">
                  {p.type.replace(/_/g, ' ')}
                </td>
                <td className="px-5 py-3.5">
                  <div className="font-semibold">{p.business.name}</div>
                  <div className="text-[11px] text-slate-500">{p.requestedBy.email}</div>
                </td>
                <td className="px-5 py-3.5 text-slate-600">{p.reason}</td>
                <td className="px-5 py-3.5">
                  <StatusBadge status={p.status} />
                </td>
                <td className="px-5 py-3.5 text-right">
                  {p.status === 'PENDING' && (
                    <button
                      type="button"
                      onClick={() => setPrivacyTarget({ id: p.id, type: p.type })}
                      className="rounded-lg bg-[#0D1A33] px-3 py-1.5 font-semibold text-white"
                    >
                      Review & Process
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal
        open={Boolean(decisionTarget)}
        onClose={() => setDecisionTarget(null)}
        title={`${decisionTarget?.decision === 'APPROVE' ? 'Approve' : 'Reject'} Request`}
        subtitle={decisionTarget?.label}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            decideMutation.mutate();
          }}
          className="space-y-3"
        >
          <textarea
            rows={3}
            required
            minLength={5}
            value={decisionNote}
            onChange={(e) => setDecisionNote(e.target.value)}
            placeholder="Record governance decision rationale for audit log..."
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDecisionTarget(null)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[#FF6A2B] px-4 py-2 text-sm font-semibold text-white"
            >
              Confirm {decisionTarget?.decision}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(privacyTarget)}
        onClose={() => setPrivacyTarget(null)}
        title="Process Privacy Request"
        subtitle={privacyTarget?.type.replace(/_/g, ' ')}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            processPrivacyMutation.mutate();
          }}
          className="space-y-3"
        >
          <select
            value={privacyStatus}
            onChange={(e) => setPrivacyStatus(e.target.value as 'COMPLETED' | 'REJECTED')}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="COMPLETED">Complete (Generates Export / Closes Tenant)</option>
            <option value="REJECTED">Reject Request</option>
          </select>
          <textarea
            rows={3}
            required
            minLength={5}
            value={privacyNote}
            onChange={(e) => setPrivacyNote(e.target.value)}
            placeholder="Resolution note..."
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPrivacyTarget(null)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={processPrivacyMutation.isPending}
              className="rounded-lg bg-[#0D1A33] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {processPrivacyMutation.isPending ? 'Saving...' : 'Confirm'}
            </button>
          </div>
        </form>
      </Modal>
    </PageEnter>
  );
}
