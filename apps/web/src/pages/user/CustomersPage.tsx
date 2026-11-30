import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { INDIAN_STATES, extractStateFromGstin } from '@viora/shared';
import { Archive, Edit3, Eye, Plus, RotateCcw, Users } from 'lucide-react';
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

interface CustomerRow {
  id: string;
  name: string;
  companyName: string | null;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  pan: string | null;
  stateCode: string | null;
  state: string | null;
  billingAddress: string | null;
  shippingAddress: string | null;
  notes: string | null;
  isArchived: boolean;
  outstandingBalance: string;
  totalBilled: string;
  invoiceCount: number;
}

export function CustomersPage() {
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [archivedTab, setArchivedTab] = useState<'false' | 'true'>('false');
  const [page, setPage] = useState(1);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CustomerRow | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [formError, setFormError] = useState('');

  const [form, setForm] = useState({
    name: '',
    companyName: '',
    phone: '',
    email: '',
    gstin: '',
    stateCode: '27',
    billingAddress: '',
    shippingAddress: '',
    notes: '',
  });

  const { data, isLoading } = useQuery({
    queryKey: ['customers', q, archivedTab, page],
    queryFn: () =>
      api.get<{
        items: CustomerRow[];
        pagination: { page: number; totalPages: number; total: number };
      }>(`/customers?q=${encodeURIComponent(q)}&archived=${archivedTab}&page=${page}&pageSize=15`),
  });

  const { data: detailData, isError: detailError } = useQuery({
    queryKey: ['customer-detail', detailId],
    queryFn: () =>
      api.get<{
        customer: CustomerRow;
        summary: {
          invoiceCount: number;
          totalBilled: string;
          totalPaid: string;
          outstandingBalance: string;
        };
        invoices: Array<{
          id: string;
          invoiceNumber: string | null;
          status: string;
          paymentStatus: string;
          issueDate: string;
          grandTotal: string;
          balanceDue: string;
        }>;
      }>(`/customers/${detailId}`),
    enabled: Boolean(detailId),
  });

  const saveMutation = useMutation({
    mutationFn: () =>
      editing
        ? api.put(`/customers/${editing.id}`, form)
        : api.post('/customers', form),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['customers'] });
      setModalOpen(false);
      setEditing(null);
    },
    onError: (err) => setFormError(err instanceof Error ? err.message : 'Failed to save customer'),
  });

  const archiveMutation = useMutation({
    mutationFn: ({ id, archived }: { id: string; archived: boolean }) =>
      api.post(`/customers/${id}/archive`, { archived }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['customers'] }),
    onError: (err) => setFormError(err instanceof Error ? err.message : 'Failed to update customer status'),
  });

  const openCreate = () => {
    setEditing(null);
    setFormError('');
    setForm({
      name: '',
      companyName: '',
      phone: '',
      email: '',
      gstin: '',
      stateCode: '27',
      billingAddress: '',
      shippingAddress: '',
      notes: '',
    });
    setModalOpen(true);
  };

  const openEdit = (c: CustomerRow) => {
    setEditing(c);
    setFormError('');
    setForm({
      name: c.name,
      companyName: c.companyName || '',
      phone: c.phone || '',
      email: c.email || '',
      gstin: c.gstin || '',
      stateCode: c.stateCode || '27',
      billingAddress: c.billingAddress || '',
      shippingAddress: c.shippingAddress || '',
      notes: c.notes || '',
    });
    setModalOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    saveMutation.mutate();
  };

  return (
    <PageEnter className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-semibold text-[#0D1A33]">Customers</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Manage billing contacts, GSTINs, addresses, and outstanding balances
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF6A2B] px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#e5581c]"
        >
          <Plus className="h-4 w-4" /> Add Customer
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3.5">
        <SearchInput
          value={q}
          onChange={(v) => {
            setQ(v);
            setPage(1);
          }}
          placeholder="Search by name, company, GSTIN, phone, or email..."
        />

        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setArchivedTab('false');
              setPage(1);
            }}
            className={`rounded-md px-3 py-1 ${
              archivedTab === 'false' ? 'bg-[#0D1A33] text-white' : 'text-slate-600'
            }`}
          >
            Active
          </button>
          <button
            type="button"
            onClick={() => {
              setArchivedTab('true');
              setPage(1);
            }}
            className={`rounded-md px-3 py-1 ${
              archivedTab === 'true' ? 'bg-[#0D1A33] text-white' : 'text-slate-600'
            }`}
          >
            Archived
          </button>
        </div>
      </div>

      {isLoading ? (
        <LoadingPanel label="Loading customers..." />
      ) : !data?.items.length ? (
        <EmptyState
          title="No customers found"
          description="Add your first customer to start generating GST or non-GST invoices."
          icon={<Users className="h-6 w-6" />}
          action={
            <button
              type="button"
              onClick={openCreate}
              className="rounded-xl bg-[#0D1A33] px-4 py-2 text-xs font-semibold text-white"
            >
              + Add Customer
            </button>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Customer / Company</th>
                  <th className="px-5 py-3">Contact</th>
                  <th className="px-5 py-3">GSTIN / State</th>
                  <th className="px-5 py-3 text-right">Invoices</th>
                  <th className="px-5 py-3 text-right">Outstanding</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <div className="font-bold text-[#0D1A33]">{c.companyName || c.name}</div>
                      {c.companyName && <div className="text-[11px] text-slate-500">{c.name}</div>}
                    </td>
                    <td className="px-5 py-3.5 text-slate-600">
                      <div>{c.phone || '-'}</div>
                      <div className="text-[11px] text-slate-400">{c.email || ''}</div>
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-[#0D1A33]">{c.gstin || 'Unregistered'}</div>
                      <div className="text-[11px] text-slate-500">
                        {c.state ? `${c.state} (${c.stateCode})` : '-'}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-right font-semibold tabular-nums">
                      {c.invoiceCount}
                    </td>
                    <td className="px-5 py-3.5 text-right font-bold text-[#FF6A2B]">
                      <Money value={c.outstandingBalance} />
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setDetailId(c.id)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-[#0D1A33]"
                          title="View Ledger"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(c)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-[#0D1A33]"
                          title="Edit"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            archiveMutation.mutate({ id: c.id, archived: !c.isArchived })
                          }
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-rose-600"
                          title={c.isArchived ? 'Restore' : 'Archive'}
                        >
                          {c.isArchived ? (
                            <RotateCcw className="h-4 w-4" />
                          ) : (
                            <Archive className="h-4 w-4" />
                          )}
                        </button>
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

      {/* Add/Edit Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Customer' : 'Add New Customer'}
        subtitle="Past issued invoice snapshots remain preserved automatically"
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="customer-name" className="block text-xs font-semibold text-slate-700">
                Contact Name *
              </label>
              <input
                id="customer-name"
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="customer-company" className="block text-xs font-semibold text-slate-700">
                Company Name
              </label>
              <input
                id="customer-company"
                type="text"
                value={form.companyName}
                onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="customer-phone" className="block text-xs font-semibold text-slate-700">
                Phone
              </label>
              <input
                id="customer-phone"
                type="text"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="customer-email" className="block text-xs font-semibold text-slate-700">
                Email
              </label>
              <input
                id="customer-email"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="customer-gstin" className="block text-xs font-semibold text-slate-700">
                GSTIN
              </label>
              <input
                id="customer-gstin"
                type="text"
                value={form.gstin}
                maxLength={15}
                onChange={(e) => {
                  const val = e.target.value.toUpperCase();
                  const detected = extractStateFromGstin(val);
                  setForm({
                    ...form,
                    gstin: val,
                    stateCode: detected ? detected.code : form.stateCode,
                  });
                }}
                placeholder="27AABCS1122D1Z4"
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm uppercase"
              />
            </div>
            <div>
              <label htmlFor="customer-state" className="block text-xs font-semibold text-slate-700">
                State
              </label>
              <select
                id="customer-state"
                value={form.stateCode}
                onChange={(e) => setForm({ ...form, stateCode: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-sm"
              >
                {INDIAN_STATES.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.code} - {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="customer-billing-address"
              className="block text-xs font-semibold text-slate-700"
            >
              Billing Address
            </label>
            <textarea
              id="customer-billing-address"
              rows={2}
              value={form.billingAddress}
              onChange={(e) => setForm({ ...form, billingAddress: e.target.value })}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label
              htmlFor="customer-shipping-address"
              className="block text-xs font-semibold text-slate-700"
            >
              Shipping Address
            </label>
            <textarea
              id="customer-shipping-address"
              rows={2}
              value={form.shippingAddress}
              onChange={(e) => setForm({ ...form, shippingAddress: e.target.value })}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          {formError && (
            <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              {formError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="rounded-xl bg-[#FF6A2B] px-5 py-2 text-sm font-semibold text-white hover:bg-[#e5581c]"
            >
              {saveMutation.isPending ? 'Saving...' : editing ? 'Save Changes' : 'Create Customer'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Customer Detail / Ledger Modal */}
      <Modal
        open={Boolean(detailId)}
        onClose={() => setDetailId(null)}
        title={detailData?.customer.companyName || detailData?.customer.name || 'Customer Ledger'}
        subtitle={detailData?.customer.gstin ? `GSTIN: ${detailData.customer.gstin}` : 'Unregistered'}
        maxWidth="max-w-2xl"
      >
        {detailError ? (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
            Failed to load customer ledger. Please try again.
          </div>
        ) : detailData ? (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="rounded-xl bg-slate-50 p-3">
                <div className="text-[11px] font-semibold text-slate-500">Total Billed</div>
                <div className="mt-1 text-base font-bold text-[#0D1A33]">
                  <Money value={detailData.summary.totalBilled} />
                </div>
              </div>
              <div className="rounded-xl bg-emerald-50 p-3">
                <div className="text-[11px] font-semibold text-emerald-700">Total Paid</div>
                <div className="mt-1 text-base font-bold text-emerald-700">
                  <Money value={detailData.summary.totalPaid} />
                </div>
              </div>
              <div className="rounded-xl bg-orange-50 p-3">
                <div className="text-[11px] font-semibold text-[#FF6A2B]">Balance Due</div>
                <div className="mt-1 text-base font-bold text-[#FF6A2B]">
                  <Money value={detailData.summary.outstandingBalance} />
                </div>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[11px] text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Invoice</th>
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">Amount</th>
                    <th className="px-3 py-2 text-right">Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {detailData.invoices.map((inv) => (
                    <tr key={inv.id}>
                      <td className="px-3 py-2 font-bold text-[#0D1A33]">
                        <Link
                          to={`/app/invoices/${inv.id}`}
                          onClick={() => setDetailId(null)}
                          className="hover:text-[#FF6A2B]"
                        >
                          {inv.invoiceNumber || 'Draft'}
                        </Link>
                      </td>
                      <td className="px-3 py-2 text-slate-500">
                        {new Date(inv.issueDate).toLocaleDateString('en-IN')}
                      </td>
                      <td className="px-3 py-2">
                        <StatusBadge status={inv.paymentStatus} />
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Money value={inv.grandTotal} />
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-[#FF6A2B]">
                        <Money value={inv.balanceDue} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <LoadingPanel label="Loading customer ledger..." />
        )}
      </Modal>
    </PageEnter>
  );
}
