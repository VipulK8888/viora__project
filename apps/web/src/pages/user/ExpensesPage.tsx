import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Receipt, Trash2 } from 'lucide-react';
import { api } from '../../lib/api';
import { EmptyState, LoadingPanel, Modal, Money, PageEnter, StatusBadge } from '../../components/ui';

export function ExpensesPage() {
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState({
    category: 'Office & Utilities',
    vendorName: '',
    amount: '',
    taxAmount: '0',
    expenseDate: new Date().toISOString().slice(0, 10),
    method: 'UPI',
    reference: '',
    notes: '',
  });
  const [error, setError] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['expenses'],
    queryFn: () =>
      api.get<{
        items: Array<{
          id: string;
          category: string;
          vendorName: string | null;
          amount: string;
          taxAmount: string;
          expenseDate: string;
          method: string;
          reference: string | null;
        }>;
        totalAmount: string;
      }>('/expenses'),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      api.post('/expenses', {
        ...form,
        amount: Number(form.amount),
        taxAmount: Number(form.taxAmount || 0),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['expenses'] });
      setModalOpen(false);
      setForm({
        category: 'Office & Utilities',
        vendorName: '',
        amount: '',
        taxAmount: '0',
        expenseDate: new Date().toISOString().slice(0, 10),
        method: 'UPI',
        reference: '',
        notes: '',
      });
    },
    onError: (err) => setError(err instanceof Error ? err.message : 'Failed to save expense'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/expenses/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['expenses'] }),
    onError: (err) => setError(err instanceof Error ? err.message : 'Failed to delete expense'),
  });

  return (
    <PageEnter className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-semibold text-[#0D1A33]">
            Business Expenses
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Optional module (controlled via Super Admin feature flags) • Total:{' '}
            <strong className="text-[#0D1A33]">
              <Money value={data?.totalAmount ?? 0} />
            </strong>
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setError('');
            setModalOpen(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF6A2B] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#e5581c]"
        >
          <Plus className="h-4 w-4" /> Record Expense
        </button>
      </div>

      {isLoading ? (
        <LoadingPanel label="Loading expenses..." />
      ) : !data?.items.length ? (
        <EmptyState
          title="No expenses recorded"
          description="Log vendor bills, logistics, rent, or utility payouts here."
          icon={<Receipt className="h-6 w-6" />}
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3">Date</th>
                <th className="px-5 py-3">Category</th>
                <th className="px-5 py-3">Vendor</th>
                <th className="px-5 py-3">Method / Ref</th>
                <th className="px-5 py-3 text-right">Amount</th>
                <th className="px-5 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.items.map((e) => (
                <tr key={e.id}>
                  <td className="px-5 py-3.5 text-slate-500">
                    {new Date(e.expenseDate).toLocaleDateString('en-IN')}
                  </td>
                  <td className="px-5 py-3.5 font-bold text-[#0D1A33]">{e.category}</td>
                  <td className="px-5 py-3.5 text-slate-600">{e.vendorName || '-'}</td>
                  <td className="px-5 py-3.5">
                    <StatusBadge status="ISSUED" label={e.method} />
                    {e.reference && <span className="ml-2 text-slate-500">{e.reference}</span>}
                  </td>
                  <td className="px-5 py-3.5 text-right font-bold text-[#0D1A33]">
                    <Money value={e.amount} />
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <button
                      type="button"
                      onClick={() => deleteMutation.mutate(e.id)}
                      className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Record Expense">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-3"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="expense-category" className="block text-xs font-semibold text-slate-700">
                Category *
              </label>
              <input
                id="expense-category"
                type="text"
                required
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="expense-vendor" className="block text-xs font-semibold text-slate-700">
                Vendor
              </label>
              <input
                id="expense-vendor"
                type="text"
                value={form.vendorName}
                onChange={(e) => setForm({ ...form, vendorName: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="expense-amount" className="block text-xs font-semibold text-slate-700">
                Amount (₹) *
              </label>
              <input
                id="expense-amount"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="expense-date" className="block text-xs font-medium text-slate-700">
                Date *
              </label>
              <input
                id="expense-date"
                type="date"
                required
                value={form.expenseDate}
                onChange={(e) => setForm({ ...form, expenseDate: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#0D1A33] focus:outline-none focus:ring-2 focus:ring-[#0D1A33]/10"
              />
            </div>
            <div>
              <label htmlFor="expense-tax" className="block text-xs font-medium text-slate-700">
                GST / Tax (₹)
              </label>
              <input
                id="expense-tax"
                type="number"
                step="0.01"
                min="0"
                value={form.taxAmount}
                onChange={(e) => setForm({ ...form, taxAmount: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#0D1A33] focus:outline-none focus:ring-2 focus:ring-[#0D1A33]/10"
              />
            </div>
            <div>
              <label htmlFor="expense-method" className="block text-xs font-medium text-slate-700">
                Payment Method
              </label>
              <select
                id="expense-method"
                value={form.method}
                onChange={(e) => setForm({ ...form, method: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#0D1A33] focus:outline-none focus:ring-2 focus:ring-[#0D1A33]/10"
              >
                <option value="UPI">UPI</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="CASH">Cash</option>
                <option value="CARD">Card</option>
                <option value="OTHER">Other</option>
              </select>
            </div>
            <div className="col-span-2">
              <label htmlFor="expense-ref" className="block text-xs font-medium text-slate-700">
                Reference / Bill #
              </label>
              <input
                id="expense-ref"
                type="text"
                value={form.reference}
                onChange={(e) => setForm({ ...form, reference: e.target.value })}
                placeholder="UTR / Invoice # / Receipt ref"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#0D1A33] focus:outline-none focus:ring-2 focus:ring-[#0D1A33]/10"
              />
            </div>
            <div className="col-span-2">
              <label htmlFor="expense-notes" className="block text-xs font-medium text-slate-700">
                Notes
              </label>
              <textarea
                id="expense-notes"
                rows={2}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Optional expense details..."
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#0D1A33] focus:outline-none focus:ring-2 focus:ring-[#0D1A33]/10"
              />
            </div>
          </div>
          {error && <p className="text-xs text-rose-600">{error}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="rounded-lg bg-[#FF6A2B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#e5581c] disabled:opacity-60"
            >
              {createMutation.isPending ? 'Saving...' : 'Save Expense'}
            </button>
          </div>
        </form>
      </Modal>
    </PageEnter>
  );
}
