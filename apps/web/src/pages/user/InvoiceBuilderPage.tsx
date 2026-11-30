import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  INDIAN_STATES,
  calculateInvoiceTotals,
  formatINR,
  isIntraStateSupply,
  type DiscountType,
  type TaxMode,
} from '@viora/shared';
import { ArrowLeft, CheckCircle2, Plus, Save, Trash2 } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { LoadingPanel, PageEnter } from '../../components/ui';

interface DraftLine {
  uid: string;
  productId: string;
  itemName: string;
  itemDescription: string;
  hsnSac: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  discountType: DiscountType;
  discountValue: number;
  taxRate: number;
}

export function InvoiceBuilderPage() {
  const { id } = useParams();
  const [createdDraftId, setCreatedDraftId] = useState<string | null>(null);
  const isEditing = Boolean(id);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { auth } = useAuth();
  const settings = auth?.activeBusiness?.settings;

  const today = new Date().toISOString().slice(0, 10);
  const defaultDue = new Date(
    Date.now() + (settings?.defaultDueDays ?? 15) * 86400_000,
  )
    .toISOString()
    .slice(0, 10);

  const [customerId, setCustomerId] = useState('');
  const [issueDate, setIssueDate] = useState(today);
  const [dueDate, setDueDate] = useState(defaultDue);
  const [placeOfSupplyCode, setPlaceOfSupplyCode] = useState(settings?.stateCode || '27');
  const [isGstInvoice, setIsGstInvoice] = useState(settings?.gstEnabled ?? true);
  const [taxMode, setTaxMode] = useState<TaxMode>(
    settings?.taxInclusiveDefault ? 'TAX_INCLUSIVE' : 'TAX_EXCLUSIVE',
  );
  const [invoiceDiscountType, setInvoiceDiscountType] = useState<DiscountType>('NONE');
  const [invoiceDiscountValue, setInvoiceDiscountValue] = useState(0);
  const [roundOffEnabled, setRoundOffEnabled] = useState(settings?.roundOffEnabled ?? false);
  const [notes, setNotes] = useState(settings?.defaultNotes || '');
  const [terms, setTerms] = useState(settings?.defaultTerms || '');
  const [items, setItems] = useState<DraftLine[]>([
    {
      uid: crypto.randomUUID(),
      productId: '',
      itemName: '',
      itemDescription: '',
      hsnSac: '',
      unit: 'Nos',
      quantity: 1,
      unitPrice: 0,
      discountType: 'NONE',
      discountValue: 0,
      taxRate: Number(settings?.defaultTaxRate ?? 18),
    },
  ]);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const { data: customersData } = useQuery({
    queryKey: ['customers-picker'],
    queryFn: () =>
      api.get<{
        items: Array<{
          id: string;
          name: string;
          companyName: string | null;
          stateCode: string | null;
        }>;
      }>('/customers?archived=false&pageSize=100'),
  });

  const { data: productsData } = useQuery({
    queryKey: ['products-picker'],
    queryFn: () =>
      api.get<{
        items: Array<{
          id: string;
          name: string;
          description: string | null;
          hsnSac: string | null;
          unit: string;
          price: string;
          taxRate: string;
        }>;
      }>('/products?archived=false&pageSize=100'),
  });

  const { data: existingData, isLoading: loadingExisting } = useQuery({
    queryKey: ['invoice-edit', id],
    queryFn: () =>
      api.get<{
        invoice: {
          customerId: string;
          status: string;
          issueDate: string;
          dueDate: string;
          placeOfSupplyCode: string;
          isGstInvoice: boolean;
          taxMode: TaxMode;
          invoiceDiscountType: DiscountType;
          invoiceDiscountValue: string;
          roundOff: string;
          notes: string | null;
          terms: string | null;
          items: Array<{
            productId: string | null;
            itemName: string;
            itemDescription: string | null;
            hsnSac: string | null;
            unit: string;
            quantity: string;
            unitPrice: string;
            discountType: DiscountType;
            discountValue: string;
            taxRate: string;
          }>;
        };
      }>(`/invoices/${id}`),
    enabled: isEditing,
  });

  useEffect(() => {
    if (existingData?.invoice) {
      const inv = existingData.invoice;
      if (inv.status !== 'DRAFT') {
        navigate(`/app/invoices/${id}`);
        return;
      }
      setCustomerId(inv.customerId);
      setIssueDate(inv.issueDate.slice(0, 10));
      setDueDate(inv.dueDate.slice(0, 10));
      setPlaceOfSupplyCode(inv.placeOfSupplyCode);
      setIsGstInvoice(inv.isGstInvoice);
      setTaxMode(inv.taxMode);
      setInvoiceDiscountType(inv.invoiceDiscountType);
      setInvoiceDiscountValue(Number(inv.invoiceDiscountValue));
      setRoundOffEnabled(Number(inv.roundOff) !== 0);
      setNotes(inv.notes || '');
      setTerms(inv.terms || '');
      setItems(
        inv.items.map((it) => ({
          uid: crypto.randomUUID(),
          productId: it.productId || '',
          itemName: it.itemName,
          itemDescription: it.itemDescription || '',
          hsnSac: it.hsnSac || '',
          unit: it.unit,
          quantity: Number(it.quantity),
          unitPrice: Number(it.unitPrice),
          discountType: it.discountType,
          discountValue: Number(it.discountValue),
          taxRate: Number(it.taxRate),
        })),
      );
    }
  }, [existingData, id, navigate]);

  const handleCustomerChange = (cid: string) => {
    setCustomerId(cid);
    const matched = customersData?.items.find((c) => c.id === cid);
    if (matched?.stateCode) {
      setPlaceOfSupplyCode(matched.stateCode);
    }
  };

  const handlePickProduct = (idx: number, prodId: string) => {
    const prod = productsData?.items.find((p) => p.id === prodId);
    setItems((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        if (!prod) return { ...row, productId: '' };
        return {
          ...row,
          productId: prod.id,
          itemName: prod.name,
          itemDescription: prod.description || '',
          hsnSac: prod.hsnSac || '',
          unit: prod.unit || 'Nos',
          unitPrice: Number(prod.price),
          taxRate: Number(prod.taxRate),
        };
      }),
    );
  };

  const isIntraState = isIntraStateSupply(settings?.stateCode || '27', placeOfSupplyCode);

  const liveCalc = useMemo(() => {
    try {
      const validItems = items.map((it) => ({
        ...it,
        itemName: it.itemName || 'Item',
        quantity: it.quantity > 0 ? it.quantity : 1,
        unitPrice: it.unitPrice >= 0 ? it.unitPrice : 0,
        taxRate: it.taxRate >= 0 ? it.taxRate : 0,
      }));
      return {
        ok: true as const,
        totals: calculateInvoiceTotals({
          items: validItems,
          isGstInvoice,
          isIntraState,
          taxMode,
          invoiceDiscountType,
          invoiceDiscountValue,
          roundOffEnabled,
        }),
      };
    } catch (e) {
      return {
        ok: false as const,
        error: e instanceof Error ? e.message : 'Invalid line values',
      };
    }
  }, [
    items,
    isGstInvoice,
    isIntraState,
    taxMode,
    invoiceDiscountType,
    invoiceDiscountValue,
    roundOffEnabled,
  ]);

  const submitInvoice = async (issueImmediately: boolean) => {
    setError('');
    if (!customerId) {
      setError('Please select a customer.');
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        customerId,
        issueDate,
        dueDate,
        placeOfSupplyCode,
        isGstInvoice,
        taxMode,
        invoiceDiscountType,
        invoiceDiscountValue: Number(invoiceDiscountValue || 0),
        roundOffEnabled,
        notes: notes || null,
        terms: terms || null,
        items: items.map((it) => ({
          productId: it.productId || null,
          itemName: it.itemName,
          itemDescription: it.itemDescription || null,
          hsnSac: it.hsnSac || null,
          unit: it.unit || 'Nos',
          quantity: Number(it.quantity),
          unitPrice: Number(it.unitPrice),
          discountType: it.discountType,
          discountValue: Number(it.discountValue || 0),
          taxRate: Number(it.taxRate || 0),
        })),
      };

      const targetId = id ?? createdDraftId;
      const saved = targetId
        ? await api.put<{ invoice: { id: string } }>(`/invoices/${targetId}`, payload)
        : await api.post<{ invoice: { id: string } }>('/invoices', payload);

      const savedId = saved.invoice.id;
      if (!targetId) {
        setCreatedDraftId(savedId);
      }

      if (issueImmediately) {
        await api.post(
          `/invoices/${savedId}/issue`,
          {},
          { 'Idempotency-Key': crypto.randomUUID() },
        );
      }

      qc.invalidateQueries({ queryKey: ['invoices'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      navigate(`/app/invoices/${savedId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save invoice');
    } finally {
      setSubmitting(false);
    }
  };

  if (isEditing && loadingExisting) {
    return <LoadingPanel label="Loading draft invoice..." />;
  }

  return (
    <PageEnter className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate(-1)}
            aria-label="Go back"
            className="rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div>
            <h1 className="font-display text-xl font-semibold text-[#0D1A33]">
              {isEditing ? 'Edit Draft Invoice' : 'Create New Invoice'}
            </h1>
            <p className="text-xs text-slate-500">
              Live decimal preview • Server recalculates and freezes snapshots on issue
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={submitting}
            onClick={() => submitInvoice(false)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-[#0D1A33] hover:bg-slate-50 disabled:opacity-50"
          >
            <Save className="h-4 w-4" /> Save Draft
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => submitInvoice(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF6A2B] px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-[#e5581c] disabled:opacity-50"
          >
            <CheckCircle2 className="h-4 w-4" />
            {submitting ? 'Processing...' : 'Save & Issue Invoice'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left: Form & Line Items */}
        <div className="space-y-5 xl:col-span-8">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <h2 className="text-sm font-bold text-[#0D1A33]">Customer & Supply Details</h2>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div className="sm:col-span-2 lg:col-span-1">
                <label htmlFor="inv-customer" className="block text-xs font-semibold text-slate-700">
                  Customer *
                </label>
                <select
                  id="inv-customer"
                  value={customerId}
                  onChange={(e) => handleCustomerChange(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Select customer...</option>
                  {customersData?.items.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.companyName ? `${c.companyName} (${c.name})` : c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="inv-issue-date" className="block text-xs font-semibold text-slate-700">
                  Issue Date
                </label>
                <input
                  id="inv-issue-date"
                  type="date"
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="inv-due-date" className="block text-xs font-semibold text-slate-700">
                  Due Date
                </label>
                <input
                  id="inv-due-date"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label
                  htmlFor="inv-place-of-supply"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Place of Supply
                </label>
                <select
                  id="inv-place-of-supply"
                  value={placeOfSupplyCode}
                  onChange={(e) => setPlaceOfSupplyCode(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-sm"
                >
                  {INDIAN_STATES.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.code} - {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="inv-billing-mode" className="block text-xs font-semibold text-slate-700">
                  Billing Mode
                </label>
                <select
                  id="inv-billing-mode"
                  value={isGstInvoice ? 'GST' : 'NONGST'}
                  onChange={(e) => setIsGstInvoice(e.target.value === 'GST')}
                  disabled={settings?.gstEnabled === false}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-sm"
                >
                  <option value="GST">GST Invoice</option>
                  <option value="NONGST">Non-GST / Bill of Supply</option>
                </select>
              </div>
              <div>
                <label htmlFor="inv-tax-mode" className="block text-xs font-semibold text-slate-700">
                  Tax Pricing
                </label>
                <select
                  id="inv-tax-mode"
                  value={taxMode}
                  onChange={(e) => setTaxMode(e.target.value as TaxMode)}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-sm"
                >
                  <option value="TAX_EXCLUSIVE">Tax Exclusive</option>
                  <option value="TAX_INCLUSIVE">Tax Inclusive</option>
                </select>
              </div>
            </div>

            {isGstInvoice && (
              <div className="mt-3 inline-flex items-center gap-2 rounded-lg bg-[#8FB4E3]/20 px-3 py-1.5 text-xs font-semibold text-[#0D1A33]">
                Tax Split: {isIntraState ? 'Intra-State (CGST + SGST)' : 'Inter-State (IGST)'}
              </div>
            )}
          </div>

          {/* Line Items */}
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#0D1A33]">Line Items</h2>
              <button
                type="button"
                onClick={() =>
                  setItems((prev) => [
                    ...prev,
                    {
                      uid: crypto.randomUUID(),
                      productId: '',
                      itemName: '',
                      itemDescription: '',
                      hsnSac: '',
                      unit: 'Nos',
                      quantity: 1,
                      unitPrice: 0,
                      discountType: 'NONE',
                      discountValue: 0,
                      taxRate: Number(settings?.defaultTaxRate ?? 18),
                    },
                  ])
                }
                className="inline-flex items-center gap-1 rounded-lg bg-[#0D1A33] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#16274a]"
              >
                <Plus className="h-3.5 w-3.5 text-[#FF6A2B]" /> Add Line
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {items.map((line, idx) => (
                <div
                  key={line.uid}
                  className="rounded-xl border border-slate-200 bg-slate-50/60 p-3.5"
                >
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                    <div className="sm:col-span-5">
                      <label
                        htmlFor={`line-${idx}-product`}
                        className="block text-[11px] font-semibold text-slate-600"
                      >
                        Pick Catalog Item (Optional)
                      </label>
                      <select
                        id={`line-${idx}-product`}
                        value={line.productId}
                        onChange={(e) => handlePickProduct(idx, e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="">Custom / Manual Item</option>
                        {productsData?.items.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} (₹{p.price} • {Number(p.taxRate)}%)
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-5">
                      <label
                        htmlFor={`line-${idx}-name`}
                        className="block text-[11px] font-semibold text-slate-600"
                      >
                        Item / Service Name *
                      </label>
                      <input
                        id={`line-${idx}-name`}
                        type="text"
                        value={line.itemName}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, itemName: e.target.value } : r)),
                          )
                        }
                        placeholder="Item name"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label
                        htmlFor={`line-${idx}-hsn`}
                        className="block text-[11px] font-semibold text-slate-600"
                      >
                        HSN / SAC
                      </label>
                      <input
                        id={`line-${idx}-hsn`}
                        type="text"
                        value={line.hsnSac}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, hsnSac: e.target.value } : r)),
                          )
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>

                  <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:grid-cols-12">
                    <div className="sm:col-span-2">
                      <label
                        htmlFor={`line-${idx}-qty`}
                        className="block text-[11px] font-semibold text-slate-600"
                      >
                        Qty
                      </label>
                      <input
                        id={`line-${idx}-qty`}
                        type="number"
                        step="0.001"
                        min="0.001"
                        value={line.quantity}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, quantity: Number(e.target.value) } : r,
                            ),
                          )
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label
                        htmlFor={`line-${idx}-rate`}
                        className="block text-[11px] font-semibold text-slate-600"
                      >
                        Rate (₹)
                      </label>
                      <input
                        id={`line-${idx}-rate`}
                        type="number"
                        step="0.01"
                        min="0"
                        value={line.unitPrice}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, unitPrice: Number(e.target.value) } : r,
                            ),
                          )
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label
                        htmlFor={`line-${idx}-discount-type`}
                        className="block text-[11px] font-semibold text-slate-600"
                      >
                        Disc Type
                      </label>
                      <select
                        id={`line-${idx}-discount-type`}
                        value={line.discountType}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((r, i) =>
                              i === idx
                                ? { ...r, discountType: e.target.value as DiscountType }
                                : r,
                            ),
                          )
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                      >
                        <option value="NONE">None</option>
                        <option value="PERCENT">%</option>
                        <option value="FLAT">₹ Flat</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label
                        htmlFor={`line-${idx}-discount-val`}
                        className="block text-[11px] font-semibold text-slate-600"
                      >
                        Disc Val
                      </label>
                      <input
                        id={`line-${idx}-discount-val`}
                        type="number"
                        step="0.01"
                        min="0"
                        disabled={line.discountType === 'NONE'}
                        value={line.discountValue}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, discountValue: Number(e.target.value) } : r,
                            ),
                          )
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs disabled:bg-slate-100"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label
                        htmlFor={`line-${idx}-tax-rate`}
                        className="block text-[11px] font-semibold text-slate-600"
                      >
                        GST %
                      </label>
                      <select
                        id={`line-${idx}-tax-rate`}
                        disabled={!isGstInvoice}
                        value={line.taxRate}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, taxRate: Number(e.target.value) } : r,
                            ),
                          )
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs disabled:bg-slate-100"
                      >
                        {[0, 5, 12, 18, 28].map((r) => (
                          <option key={r} value={r}>
                            {r}%
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex items-end justify-between sm:col-span-2">
                      <div className="text-right text-xs font-bold text-[#0D1A33]">
                        {liveCalc.ok && liveCalc.totals.items[idx]
                          ? formatINR(liveCalc.totals.items[idx]!.lineTotal)
                          : '-'}
                      </div>
                      {items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                          className="rounded-lg p-1.5 text-rose-500 hover:bg-rose-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:grid-cols-2">
            <div>
              <label htmlFor="inv-notes" className="block text-xs font-semibold text-slate-700">
                Customer Notes
              </label>
              <textarea
                id="inv-notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional note shown on invoice..."
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label htmlFor="inv-terms" className="block text-xs font-semibold text-slate-700">
                Terms & Conditions
              </label>
              <textarea
                id="inv-terms"
                rows={3}
                value={terms}
                onChange={(e) => setTerms(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
          </div>
        </div>

        {/* Right: Live Decimal Totals Summary */}
        <div className="xl:col-span-4">
          <div className="sticky top-22 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <h2 className="font-display text-base font-bold text-[#0D1A33]">
              Invoice Summary Preview
            </h2>

            <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3">
              <div>
                <label
                  htmlFor="inv-discount-type"
                  className="block text-[11px] font-semibold text-slate-600"
                >
                  Overall Discount
                </label>
                <select
                  id="inv-discount-type"
                  value={invoiceDiscountType}
                  onChange={(e) => setInvoiceDiscountType(e.target.value as DiscountType)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs"
                >
                  <option value="NONE">None</option>
                  <option value="PERCENT">Percent (%)</option>
                  <option value="FLAT">Flat (₹)</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="inv-discount-value"
                  className="block text-[11px] font-semibold text-slate-600"
                >
                  Value
                </label>
                <input
                  id="inv-discount-value"
                  type="number"
                  step="0.01"
                  min="0"
                  disabled={invoiceDiscountType === 'NONE'}
                  value={invoiceDiscountValue}
                  onChange={(e) => setInvoiceDiscountValue(Number(e.target.value))}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <label className="col-span-2 mt-1 flex items-center gap-2 text-xs font-semibold text-[#0D1A33]">
                <input
                  type="checkbox"
                  checked={roundOffEnabled}
                  onChange={(e) => setRoundOffEnabled(e.target.checked)}
                  className="h-4 w-4 accent-[#FF6A2B]"
                />
                Round Off Grand Total to Nearest Rupee
              </label>
            </div>

            {liveCalc.ok ? (
              <div className="mt-5 space-y-2.5 text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span className="font-semibold tabular-nums">
                    {formatINR(liveCalc.totals.subtotal)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Total Discount</span>
                  <span className="font-semibold text-emerald-700 tabular-nums">
                    - {formatINR(liveCalc.totals.discountTotal)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Taxable Value</span>
                  <span className="font-semibold tabular-nums">
                    {formatINR(liveCalc.totals.taxableTotal)}
                  </span>
                </div>

                {isGstInvoice && (
                  <>
                    {isIntraState ? (
                      <>
                        <div className="flex justify-between text-slate-600">
                          <span>CGST</span>
                          <span className="tabular-nums">
                            {formatINR(liveCalc.totals.cgstTotal)}
                          </span>
                        </div>
                        <div className="flex justify-between text-slate-600">
                          <span>SGST</span>
                          <span className="tabular-nums">
                            {formatINR(liveCalc.totals.sgstTotal)}
                          </span>
                        </div>
                      </>
                    ) : (
                      <div className="flex justify-between text-slate-600">
                        <span>IGST</span>
                        <span className="tabular-nums">
                          {formatINR(liveCalc.totals.igstTotal)}
                        </span>
                      </div>
                    )}
                  </>
                )}

                {Number(liveCalc.totals.roundOff) !== 0 && (
                  <div className="flex justify-between text-slate-600">
                    <span>Round Off</span>
                    <span className="tabular-nums">{formatINR(liveCalc.totals.roundOff)}</span>
                  </div>
                )}

                <div className="flex justify-between rounded-xl bg-[#0D1A33] px-4 py-3 text-base font-bold text-white">
                  <span>Grand Total</span>
                  <span className="tabular-nums text-[#FF6A2B]">
                    {formatINR(liveCalc.totals.grandTotal)}
                  </span>
                </div>
              </div>
            ) : (
              <div className="mt-4 rounded-xl bg-rose-50 p-3 text-xs text-rose-700">
                {liveCalc.error}
              </div>
            )}
          </div>
        </div>
      </div>
    </PageEnter>
  );
}
