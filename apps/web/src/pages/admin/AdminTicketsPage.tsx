import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Paperclip, Send } from 'lucide-react';
import { api } from '../../lib/api';
import { LoadingPanel, Modal, PageEnter, StatusBadge } from '../../components/ui';

export function AdminTicketsPage() {
  const qc = useQueryClient();
  const [statusFilter, setStatusFilter] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [isInternalNote, setIsInternalNote] = useState(false);
  const [actionError, setActionError] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['admin-tickets', statusFilter],
    queryFn: () =>
      api.get<{
        tickets: Array<{
          id: string;
          ticketNumber: string;
          subject: string;
          priority: string;
          status: string;
          business: { name: string };
          createdBy: { name: string; email: string };
          assignedAdmin: { name: string } | null;
          updatedAt: string;
        }>;
      }>(`/admin/tickets?status=${statusFilter}`),
  });

  const { data: detail } = useQuery({
    queryKey: ['admin-ticket-detail', activeId],
    queryFn: () =>
      api.get<{
        ticket: {
          id: string;
          ticketNumber: string;
          subject: string;
          status: string;
          priority: string;
          business: { name: string };
          messages: Array<{
            id: string;
            body: string;
            senderRole: string;
            isInternalNote: boolean;
            createdAt: string;
            sender: { name: string };
          }>;
          attachments?: Array<{ id: string; originalName: string; sizeBytes: number }>;
        };
      }>(`/admin/tickets/${activeId}`),
    enabled: Boolean(activeId),
  });

  const patchTicket = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      api.patch(`/admin/tickets/${activeId}`, payload),
    onSuccess: () => {
      setActionError('');
      qc.invalidateQueries({ queryKey: ['admin-tickets'] });
      qc.invalidateQueries({ queryKey: ['admin-ticket-detail', activeId] });
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Ticket update failed'),
  });

  const replyMutation = useMutation({
    mutationFn: () =>
      api.post(`/admin/tickets/${activeId}/reply`, { body: replyBody, isInternalNote }),
    onSuccess: () => {
      setActionError('');
      setReplyBody('');
      qc.invalidateQueries({ queryKey: ['admin-ticket-detail', activeId] });
      qc.invalidateQueries({ queryKey: ['admin-tickets'] });
    },
    onError: (err) => setActionError(err instanceof Error ? err.message : 'Failed to send reply'),
  });

  return (
    <PageEnter className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-semibold text-[#0D1A33]">
            Support Ticket Triage
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Assign tickets, reply to businesses, resolve issues, or escalate to Super Admin
          </p>
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"
        >
          <option value="">All Statuses</option>
          <option value="OPEN">Open</option>
          <option value="IN_PROGRESS">In Progress</option>
          <option value="ESCALATED">Escalated</option>
          <option value="RESOLVED">Resolved</option>
        </select>
      </div>

      {isLoading ? (
        <LoadingPanel label="Loading support queue..." />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3">Ticket</th>
                <th className="px-5 py-3">Business & User</th>
                <th className="px-5 py-3">Priority</th>
                <th className="px-5 py-3">Status</th>
                <th className="px-5 py-3">Assigned</th>
                <th className="px-5 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data?.tickets.map((t) => (
                <tr key={t.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3.5">
                    <div className="font-bold text-[#FF6A2B]">{t.ticketNumber}</div>
                    <div className="font-semibold text-[#0D1A33]">{t.subject}</div>
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="font-semibold text-slate-700">{t.business.name}</div>
                    <div className="text-[11px] text-slate-400">{t.createdBy.email}</div>
                  </td>
                  <td className="px-5 py-3.5">
                    <StatusBadge status={t.priority} />
                  </td>
                  <td className="px-5 py-3.5">
                    <StatusBadge status={t.status} />
                  </td>
                  <td className="px-5 py-3.5 text-slate-600">
                    {t.assignedAdmin?.name || 'Unassigned'}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <button
                      type="button"
                      onClick={() => setActiveId(t.id)}
                      className="rounded-lg bg-[#0D1A33] px-3 py-1.5 font-semibold text-white"
                    >
                      Open
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={Boolean(activeId)}
        onClose={() => setActiveId(null)}
        title={detail?.ticket.ticketNumber || 'Ticket'}
        subtitle={`${detail?.ticket.business.name || ''} • ${detail?.ticket.subject || ''}`}
        maxWidth="max-w-2xl"
      >
        {detail ? (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={patchTicket.isPending}
                onClick={() => patchTicket.mutate({ assignToMe: true, status: 'IN_PROGRESS' })}
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-[#0D1A33] disabled:opacity-50"
              >
                Assign to Me
              </button>
              <button
                type="button"
                disabled={patchTicket.isPending}
                onClick={() => patchTicket.mutate({ status: 'RESOLVED' })}
                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                Mark Resolved
              </button>
              <button
                type="button"
                disabled={patchTicket.isPending}
                onClick={() =>
                  patchTicket.mutate({
                    status: 'ESCALATED',
                    escalatedReason: 'Escalated by Admin for Super Admin review',
                  })
                }
                className="rounded-lg bg-[#FF6A2B] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                Escalate to Super Admin
              </button>
            </div>

            <div className="max-h-64 space-y-2 overflow-y-auto rounded-xl bg-slate-50 p-3">
              {detail.ticket.messages.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-xl p-3 text-xs ${
                    m.isInternalNote
                      ? 'border border-amber-200 bg-amber-50 text-amber-900'
                      : m.senderRole === 'USER'
                        ? 'bg-white text-[#0D1A33] ring-1 ring-slate-200'
                        : 'bg-[#0D1A33] text-white'
                  }`}
                >
                  <div className="flex justify-between text-[11px] opacity-80">
                    <strong>
                      {m.sender.name} ({m.senderRole})
                      {m.isInternalNote ? ' [INTERNAL NOTE]' : ''}
                    </strong>
                    <span>{new Date(m.createdAt).toLocaleString('en-IN')}</span>
                  </div>
                  <p className="mt-1">{m.body}</p>
                </div>
              ))}
            </div>

            {detail.ticket.attachments && detail.ticket.attachments.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {detail.ticket.attachments.map((att) => (
                  <a
                    key={att.id}
                    href={`/api/v1/tickets/attachments/${att.id}/download`}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-[#0D1A33] hover:bg-slate-100"
                  >
                    <Paperclip className="h-3 w-3" /> {att.originalName}
                  </a>
                ))}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (replyBody.trim()) replyMutation.mutate();
              }}
              className="space-y-2"
            >
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                <input
                  type="checkbox"
                  checked={isInternalNote}
                  onChange={(e) => setIsInternalNote(e.target.checked)}
                />
                Internal Admin Note (hidden from business user)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  placeholder="Write reply..."
                  className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  disabled={replyMutation.isPending}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#FF6A2B] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                >
                  <Send className="h-4 w-4" /> {replyMutation.isPending ? 'Sending...' : 'Reply'}
                </button>
              </div>
              {actionError && <p className="text-xs text-rose-600">{actionError}</p>}
            </form>
          </div>
        ) : (
          <LoadingPanel label="Loading ticket..." />
        )}
      </Modal>
    </PageEnter>
  );
}
