import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HelpCircle, Paperclip, Plus, Send } from 'lucide-react';
import { api } from '../../lib/api';
import { EmptyState, LoadingPanel, Modal, PageEnter, StatusBadge } from '../../components/ui';

export function SupportPage() {
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [activeTicketId, setActiveTicketId] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [form, setForm] = useState({
    subject: '',
    description: '',
    category: 'GENERAL',
    priority: 'MEDIUM',
  });
  const [error, setError] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['tickets'],
    queryFn: () =>
      api.get<{
        tickets: Array<{
          id: string;
          ticketNumber: string;
          subject: string;
          category: string;
          priority: string;
          status: string;
          updatedAt: string;
          _count: { messages: number };
        }>;
      }>('/tickets'),
  });

  const { data: detailData } = useQuery({
    queryKey: ['ticket-detail', activeTicketId],
    queryFn: () =>
      api.get<{
        ticket: {
          id: string;
          ticketNumber: string;
          subject: string;
          status: string;
          priority: string;
          messages: Array<{
            id: string;
            body: string;
            senderRole: string;
            createdAt: string;
            sender: { name: string; platformRole: string };
          }>;
          attachments: Array<{ id: string; originalName: string; sizeBytes: number }>;
        };
      }>(`/tickets/${activeTicketId}`),
    enabled: Boolean(activeTicketId),
  });

  const createMutation = useMutation({
    mutationFn: () => api.post('/tickets', form),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tickets'] });
      setCreateOpen(false);
      setForm({ subject: '', description: '', category: 'GENERAL', priority: 'MEDIUM' });
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Failed to create ticket'),
  });

  const replyMutation = useMutation({
    mutationFn: () => api.post(`/tickets/${activeTicketId}/messages`, { body: replyBody }),
    onSuccess: () => {
      setError('');
      setReplyBody('');
      qc.invalidateQueries({ queryKey: ['ticket-detail', activeTicketId] });
      qc.invalidateQueries({ queryKey: ['tickets'] });
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Failed to send reply'),
  });

  const uploadAttachment = async (file: File) => {
    if (!activeTicketId) return;
    const fd = new FormData();
    fd.append('file', file);
    await api.post(`/tickets/${activeTicketId}/attachments`, fd);
    qc.invalidateQueries({ queryKey: ['ticket-detail', activeTicketId] });
  };

  return (
    <PageEnter className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-semibold text-[#0D1A33]">
            Support & Helpdesk
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Raise support tickets, attach screenshots/documents, and track Viora Admin responses
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setError('');
            setCreateOpen(true);
          }}
          className="inline-flex items-center gap-2 rounded-lg bg-[#FF6A2B] px-4 py-2 text-sm font-semibold text-white"
        >
          <Plus className="h-4 w-4" /> Raise Ticket
        </button>
      </div>

      {isLoading ? (
        <LoadingPanel label="Loading support tickets..." />
      ) : !data?.tickets.length ? (
        <EmptyState
          title="No support tickets"
          description="Need help with GST rules, templates, or account settings? Open a ticket anytime."
          icon={<HelpCircle className="h-6 w-6" />}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {data.tickets.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTicketId(t.id)}
              className="rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-xs transition hover:border-[#8FB4E3] hover:shadow-md"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#FF6A2B]">{t.ticketNumber}</span>
                <div className="flex gap-1.5">
                  <StatusBadge status={t.priority} />
                  <StatusBadge status={t.status} />
                </div>
              </div>
              <h3 className="mt-2 font-display text-sm font-bold text-[#0D1A33]">{t.subject}</h3>
              <div className="mt-3 flex justify-between text-[11px] text-slate-500">
                <span>
                  {t.category} • {t._count.messages} messages
                </span>
                <span>{new Date(t.updatedAt).toLocaleDateString('en-IN')}</span>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Create Ticket Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Raise Support Ticket">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-3"
        >
          <div>
            <label htmlFor="ticket-subject" className="block text-xs font-semibold text-slate-700">
              Subject *
            </label>
            <input
              id="ticket-subject"
              type="text"
              required
              minLength={4}
              value={form.subject}
              onChange={(e) => setForm({ ...form, subject: e.target.value })}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="ticket-category" className="block text-xs font-semibold text-slate-700">
                Category
              </label>
              <select
                id="ticket-category"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="GENERAL">General</option>
                <option value="BILLING">Billing</option>
                <option value="GST">GST & Tax</option>
                <option value="TECHNICAL">Technical</option>
                <option value="ACCOUNT">Account</option>
              </select>
            </div>
            <div>
              <label htmlFor="ticket-priority" className="block text-xs font-semibold text-slate-700">
                Priority
              </label>
              <select
                id="ticket-priority"
                value={form.priority}
                onChange={(e) => setForm({ ...form, priority: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="LOW">Low</option>
                <option value="MEDIUM">Medium</option>
                <option value="HIGH">High</option>
                <option value="URGENT">Urgent</option>
              </select>
            </div>
          </div>
          <div>
            <label
              htmlFor="ticket-description"
              className="block text-xs font-semibold text-slate-700"
            >
              Description *
            </label>
            <textarea
              id="ticket-description"
              rows={4}
              required
              minLength={10}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          {error && <p className="text-xs text-rose-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[#FF6A2B] px-5 py-2 text-sm font-semibold text-white"
            >
              Submit Ticket
            </button>
          </div>
        </form>
      </Modal>

      {/* Ticket Thread Modal */}
      <Modal
        open={Boolean(activeTicketId)}
        onClose={() => setActiveTicketId(null)}
        title={detailData?.ticket.ticketNumber || 'Ticket Thread'}
        subtitle={detailData?.ticket.subject}
        maxWidth="max-w-2xl"
      >
        {detailData ? (
          <div className="space-y-4">
            <div className="max-h-72 space-y-2.5 overflow-y-auto rounded-xl bg-slate-50 p-3">
              {detailData.ticket.messages.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-xl p-3 text-xs ${
                    m.senderRole === 'USER'
                      ? 'bg-white text-[#0D1A33] ring-1 ring-slate-200'
                      : 'bg-[#0D1A33] text-white'
                  }`}
                >
                  <div className="flex justify-between text-[11px] opacity-75">
                    <strong>
                      {m.sender.name} ({m.senderRole})
                    </strong>
                    <span>{new Date(m.createdAt).toLocaleString('en-IN')}</span>
                  </div>
                  <p className="mt-1 whitespace-pre-line">{m.body}</p>
                </div>
              ))}
            </div>

            {detailData.ticket.attachments.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {detailData.ticket.attachments.map((att) => (
                  <a
                    key={att.id}
                    href={`/api/v1/tickets/attachments/${att.id}/download`}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-[#0D1A33]"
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
              className="flex gap-2"
            >
              <input
                type="text"
                value={replyBody}
                onChange={(e) => setReplyBody(e.target.value)}
                placeholder="Write a reply..."
                className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <label className="inline-flex cursor-pointer items-center rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50">
                <Paperclip className="h-4 w-4" />
                <input
                  type="file"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      void uploadAttachment(f).catch((err) =>
                        setError(err instanceof Error ? err.message : 'Attachment upload failed'),
                      );
                    }
                  }}
                />
              </label>
              <button
                type="submit"
                disabled={replyMutation.isPending}
                className="inline-flex items-center gap-1 rounded-lg bg-[#FF6A2B] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                <Send className="h-4 w-4" /> {replyMutation.isPending ? 'Sending...' : 'Send'}
              </button>
            </form>
            {error && <p className="text-xs text-rose-600">{error}</p>}
          </div>
        ) : (
          <LoadingPanel label="Loading conversation..." />
        )}
      </Modal>
    </PageEnter>
  );
}
