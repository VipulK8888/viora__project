import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Edit3, Package, Plus, RotateCcw, Search } from 'lucide-react';
import { api } from '../../lib/api';
import {
  EmptyState,
  LoadingPanel,
  Modal,
  Money,
  PaginationBar,
  StatusBadge,
} from '../../components/ui';

interface ProductRow {
  id: string;
  type: 'PRODUCT' | 'SERVICE';
  sku: string | null;
  name: string;
  description: string | null;
  unit: string;
  price: string;
  taxRate: string;
  hsnSac: string | null;
  trackStock: boolean;
  stockQuantity: number;
  lowStockThreshold: number;
  isLowStock: boolean;
  isArchived: boolean;
}

export function ProductsPage() {
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'PRODUCT' | 'SERVICE'>('ALL');
  const [archivedTab, setArchivedTab] = useState<'false' | 'true'>('false');
  const [page, setPage] = useState(1);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ProductRow | null>(null);
  const [formError, setFormError] = useState('');

  const [form, setForm] = useState({
    type: 'PRODUCT' as 'PRODUCT' | 'SERVICE',
    sku: '',
    name: '',
    description: '',
    unit: 'Nos',
    price: '',
    taxRate: '18',
    hsnSac: '',
    trackStock: false,
    stockQuantity: '0',
    lowStockThreshold: '5',
  });

  const { data, isLoading } = useQuery({
    queryKey: ['products', q, typeFilter, archivedTab, page],
    queryFn: () =>
      api.get<{
        items: ProductRow[];
        pagination: { page: number; totalPages: number; total: number };
      }>(
        `/products?q=${encodeURIComponent(q)}&type=${typeFilter}&archived=${archivedTab}&page=${page}&pageSize=15`,
      ),
  });

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        ...form,
        price: Number(form.price),
        taxRate: Number(form.taxRate),
        stockQuantity: Number(form.stockQuantity || 0),
        lowStockThreshold: Number(form.lowStockThreshold || 5),
      };
      return editing ? api.put(`/products/${editing.id}`, payload) : api.post('/products', payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['products'] });
      setModalOpen(false);
      setEditing(null);
    },
    onError: (err) => setFormError(err instanceof Error ? err.message : 'Failed to save item'),
  });

  const archiveMutation = useMutation({
    mutationFn: ({ id, archived }: { id: string; archived: boolean }) =>
      api.post(`/products/${id}/archive`, { archived }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['products'] }),
  });

  const openCreate = () => {
    setEditing(null);
    setFormError('');
    setForm({
      type: 'PRODUCT',
      sku: '',
      name: '',
      description: '',
      unit: 'Nos',
      price: '',
      taxRate: '18',
      hsnSac: '',
      trackStock: false,
      stockQuantity: '0',
      lowStockThreshold: '5',
    });
    setModalOpen(true);
  };

  const openEdit = (p: ProductRow) => {
    setEditing(p);
    setFormError('');
    setForm({
      type: p.type,
      sku: p.sku || '',
      name: p.name,
      description: p.description || '',
      unit: p.unit,
      price: p.price,
      taxRate: String(Number(p.taxRate)),
      hsnSac: p.hsnSac || '',
      trackStock: p.trackStock,
      stockQuantity: String(p.stockQuantity),
      lowStockThreshold: String(p.lowStockThreshold),
    });
    setModalOpen(true);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-[#0D1A33]">
            Products & Services
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Maintain pricing, GST tax slabs, HSN/SAC codes, and optional inventory counts
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-xl bg-[#FF6A2B] px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-[#e5581c]"
        >
          <Plus className="h-4 w-4" /> Add Item
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5">
        <div className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Search by item name, SKU, or HSN/SAC..."
            className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'ALL' | 'PRODUCT' | 'SERVICE')}
            className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-[#0D1A33]"
          >
            <option value="ALL">All Types</option>
            <option value="PRODUCT">Products Only</option>
            <option value="SERVICE">Services Only</option>
          </select>
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setArchivedTab('false')}
              className={`rounded-lg px-3 py-1.5 ${
                archivedTab === 'false' ? 'bg-[#0D1A33] text-white' : 'text-slate-600'
              }`}
            >
              Active
            </button>
            <button
              type="button"
              onClick={() => setArchivedTab('true')}
              className={`rounded-lg px-3 py-1.5 ${
                archivedTab === 'true' ? 'bg-[#0D1A33] text-white' : 'text-slate-600'
              }`}
            >
              Archived
            </button>
          </div>
        </div>
      </div>

      {isLoading ? (
        <LoadingPanel label="Loading catalog..." />
      ) : !data?.items.length ? (
        <EmptyState
          title="No catalog items yet"
          description="Add products or services with prices, HSN/SAC, and GST rates for quick invoicing."
          icon={<Package className="h-6 w-6" />}
          action={
            <button
              type="button"
              onClick={openCreate}
              className="rounded-xl bg-[#0D1A33] px-4 py-2 text-xs font-semibold text-white"
            >
              + Add Product / Service
            </button>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Item / SKU</th>
                  <th className="px-5 py-3">Type</th>
                  <th className="px-5 py-3">HSN / SAC</th>
                  <th className="px-5 py-3 text-right">Rate</th>
                  <th className="px-5 py-3 text-right">GST %</th>
                  <th className="px-5 py-3 text-right">Stock</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.items.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <div className="font-bold text-[#0D1A33]">{p.name}</div>
                      {p.sku && <div className="text-[11px] text-slate-400">SKU: {p.sku}</div>}
                    </td>
                    <td className="px-5 py-3.5">
                      <StatusBadge status={p.type === 'PRODUCT' ? 'ISSUED' : 'IN_PROGRESS'} label={p.type} />
                    </td>
                    <td className="px-5 py-3.5 text-slate-600">{p.hsnSac || '-'}</td>
                    <td className="px-5 py-3.5 text-right font-semibold text-[#0D1A33]">
                      <Money value={p.price} /> / {p.unit}
                    </td>
                    <td className="px-5 py-3.5 text-right font-semibold tabular-nums">
                      {Number(p.taxRate)}%
                    </td>
                    <td className="px-5 py-3.5 text-right tabular-nums">
                      {p.trackStock ? (
                        <span className={p.isLowStock ? 'font-bold text-rose-600' : 'text-slate-700'}>
                          {p.stockQuantity} {p.unit} {p.isLowStock ? '(Low)' : ''}
                        </span>
                      ) : (
                        <span className="text-slate-400">Not tracked</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(p)}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-[#0D1A33]"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            archiveMutation.mutate({ id: p.id, archived: !p.isArchived })
                          }
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-rose-600"
                        >
                          {p.isArchived ? (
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

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Catalog Item' : 'Add Product / Service'}
        maxWidth="max-w-lg"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setFormError('');
            saveMutation.mutate();
          }}
          className="space-y-3.5"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="product-type" className="block text-xs font-semibold text-slate-700">
                Type
              </label>
              <select
                id="product-type"
                value={form.type}
                onChange={(e) =>
                  setForm({
                    ...form,
                    type: e.target.value as 'PRODUCT' | 'SERVICE',
                    trackStock: e.target.value === 'SERVICE' ? false : form.trackStock,
                  })
                }
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="PRODUCT">Product (Goods)</option>
                <option value="SERVICE">Service</option>
              </select>
            </div>
            <div>
              <label htmlFor="product-sku" className="block text-xs font-semibold text-slate-700">
                SKU / Code
              </label>
              <input
                id="product-sku"
                type="text"
                value={form.sku}
                onChange={(e) => setForm({ ...form, sku: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="product-name" className="block text-xs font-semibold text-slate-700">
              Name *
            </label>
            <input
              id="product-name"
              type="text"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label htmlFor="product-price" className="block text-xs font-semibold text-slate-700">
                Unit Price (₹) *
              </label>
              <input
                id="product-price"
                type="number"
                step="0.01"
                min="0"
                required
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label
                htmlFor="product-tax-rate"
                className="block text-xs font-semibold text-slate-700"
              >
                GST % *
              </label>
              <select
                id="product-tax-rate"
                value={form.taxRate}
                onChange={(e) => setForm({ ...form, taxRate: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                {[0, 5, 12, 18, 28].map((r) => (
                  <option key={r} value={r}>
                    {r}%
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="product-unit" className="block text-xs font-semibold text-slate-700">
                Unit
              </label>
              <input
                id="product-unit"
                type="text"
                value={form.unit}
                onChange={(e) => setForm({ ...form, unit: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label htmlFor="product-hsn-sac" className="block text-xs font-semibold text-slate-700">
              HSN / SAC Code
            </label>
            <input
              id="product-hsn-sac"
              type="text"
              value={form.hsnSac}
              onChange={(e) => setForm({ ...form, hsnSac: e.target.value })}
              placeholder="e.g. 85176290 or 998314"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          {form.type === 'PRODUCT' && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
              <label className="flex items-center gap-2 text-xs font-semibold text-[#0D1A33]">
                <input
                  type="checkbox"
                  checked={form.trackStock}
                  onChange={(e) => setForm({ ...form, trackStock: e.target.checked })}
                  className="h-4 w-4 accent-[#FF6A2B]"
                />
                Track Inventory Stock (Auto-deducts on Invoice Issue)
              </label>
              {form.trackStock && (
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="product-stock-quantity"
                      className="block text-[11px] font-semibold text-slate-600"
                    >
                      Current Stock
                    </label>
                    <input
                      id="product-stock-quantity"
                      type="number"
                      step="0.001"
                      min="0"
                      value={form.stockQuantity}
                      onChange={(e) => setForm({ ...form, stockQuantity: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="product-low-stock-threshold"
                      className="block text-[11px] font-semibold text-slate-600"
                    >
                      Low Stock Alert At
                    </label>
                    <input
                      id="product-low-stock-threshold"
                      type="number"
                      step="0.001"
                      min="0"
                      value={form.lowStockThreshold}
                      onChange={(e) => setForm({ ...form, lowStockThreshold: e.target.value })}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {formError && (
            <div className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              {formError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="rounded-xl bg-[#FF6A2B] px-5 py-2 text-sm font-semibold text-white"
            >
              {saveMutation.isPending ? 'Saving...' : 'Save Item'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
