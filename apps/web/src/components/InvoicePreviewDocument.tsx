import { amountInWordsINR, formatINR } from '@viora/shared';

export interface InvoicePreviewData {
  invoiceNumber: string | null;
  status: string;
  paymentStatus: string;
  issueDate: string;
  dueDate: string;
  placeOfSupplyCode: string;
  placeOfSupplyName: string;
  isGstInvoice: boolean;
  taxMode: string;
  subtotal: string;
  discountTotal: string;
  taxableTotal: string;
  cgstTotal: string;
  sgstTotal: string;
  igstTotal: string;
  taxTotal: string;
  roundOff: string;
  grandTotal: string;
  creditedTotal: string;
  paidTotal: string;
  balanceDue: string;
  notes?: string | null;
  terms?: string | null;
  businessSnapshotJson?: {
    name?: string;
    gstin?: string | null;
    phone?: string | null;
    email?: string | null;
    addressLine1?: string | null;
    city?: string | null;
    state?: string | null;
    pincode?: string | null;
    bankName?: string | null;
    bankAccountNumber?: string | null;
    bankIfsc?: string | null;
    upiId?: string | null;
    logoPath?: string | null;
  } | null;
  customerSnapshotJson?: {
    name?: string;
    companyName?: string | null;
    gstin?: string | null;
    phone?: string | null;
    email?: string | null;
    billingAddress?: string | null;
  } | null;
  customer?: {
    name: string;
    companyName?: string | null;
    gstin?: string | null;
    phone?: string | null;
    email?: string | null;
    billingAddress?: string | null;
  };
  items: Array<{
    id?: string;
    itemName: string;
    itemDescription?: string | null;
    hsnSac?: string | null;
    unit: string;
    quantity: string | number;
    unitPrice: string | number;
    discountAmount: string | number;
    taxRate: string | number;
    taxableAmount: string | number;
    taxAmount: string | number;
    lineTotal: string | number;
  }>;
}

export function InvoicePreviewDocument({
  invoice,
  template = 'CLASSIC',
  fallbackBusiness,
}: {
  invoice: InvoicePreviewData;
  template?: 'CLASSIC' | 'MODERN' | 'COMPACT';
  fallbackBusiness?: {
    name: string;
    gstin?: string | null;
    phone?: string | null;
    email?: string | null;
    addressLine1?: string | null;
    city?: string | null;
    state?: string | null;
    pincode?: string | null;
    bankName?: string | null;
    bankAccountNumber?: string | null;
    bankIfsc?: string | null;
    upiId?: string | null;
    logoPath?: string | null;
  };
}) {
  const biz = invoice.businessSnapshotJson ?? fallbackBusiness ?? { name: 'Business' };
  const cust = invoice.customerSnapshotJson ?? invoice.customer ?? { name: 'Customer' };
  const isModern = template === 'MODERN';
  const isCompact = template === 'COMPACT';

  return (
    <div className="print-only-container overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      {/* Header */}
      <div
        className={`px-8 py-6 ${
          isModern
            ? 'border-b-4 border-[#FF6A2B] bg-[#0D1A33] text-white'
            : 'border-b border-slate-200 border-t-4 border-t-[#FF6A2B] bg-white text-[#0D1A33]'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            {biz.logoPath && (
              <img
                src="/api/v1/business/settings/logo"
                alt={biz.name}
                className="h-14 w-14 rounded-xl bg-white object-contain p-1 ring-1 ring-slate-200"
              />
            )}
            <div>
              <h2 className="font-display text-xl font-extrabold">{biz.name}</h2>
              <p className={`mt-1 text-xs ${isModern ? 'text-[#8FB4E3]' : 'text-slate-500'}`}>
                {[biz.addressLine1, biz.city, biz.state, biz.pincode].filter(Boolean).join(', ')}
              </p>
              <p className={`mt-0.5 text-xs ${isModern ? 'text-slate-300' : 'text-slate-500'}`}>
                {biz.gstin ? `GSTIN: ${biz.gstin} • ` : ''}
                {biz.phone || ''} {biz.email ? `• ${biz.email}` : ''}
              </p>
            </div>
          </div>

          <div className="text-right">
            <div
              className={`font-display text-lg font-extrabold tracking-wide ${
                isModern ? 'text-[#FF6A2B]' : 'text-[#0D1A33]'
              }`}
            >
              {invoice.isGstInvoice ? 'TAX INVOICE' : 'BILL OF SUPPLY'}
            </div>
            <div className="mt-1 text-sm font-bold">
              {invoice.invoiceNumber || 'DRAFT PREVIEW'}
            </div>
            <div className={`mt-0.5 text-xs ${isModern ? 'text-[#8FB4E3]' : 'text-slate-500'}`}>
              {invoice.status} • {invoice.paymentStatus}
            </div>
          </div>
        </div>
      </div>

      {/* Bill To & Dates */}
      <div className="grid grid-cols-1 gap-4 border-b border-slate-100 bg-slate-50/70 px-8 py-5 sm:grid-cols-2">
        <div>
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#FF6A2B]">
            Bill To
          </div>
          <div className="mt-1 text-sm font-bold text-[#0D1A33]">
            {cust.companyName || cust.name}
          </div>
          {cust.companyName && cust.name && (
            <div className="text-xs text-slate-600">Attn: {cust.name}</div>
          )}
          {cust.billingAddress && (
            <div className="mt-0.5 text-xs text-slate-600">{cust.billingAddress}</div>
          )}
          <div className="mt-1 text-xs text-slate-500">
            {cust.gstin ? `GSTIN: ${cust.gstin}` : 'Unregistered / B2C'}
            {cust.phone ? ` • Ph: ${cust.phone}` : ''}
          </div>
        </div>

        <div className="space-y-1 text-xs sm:text-right">
          <div>
            <span className="text-slate-500">Issue Date:</span>{' '}
            <strong className="text-[#0D1A33]">
              {new Date(invoice.issueDate).toLocaleDateString('en-IN')}
            </strong>
          </div>
          <div>
            <span className="text-slate-500">Due Date:</span>{' '}
            <strong className="text-[#0D1A33]">
              {new Date(invoice.dueDate).toLocaleDateString('en-IN')}
            </strong>
          </div>
          <div>
            <span className="text-slate-500">Place of Supply:</span>{' '}
            <strong className="text-[#0D1A33]">
              {invoice.placeOfSupplyName} ({invoice.placeOfSupplyCode})
            </strong>
          </div>
          <div>
            <span className="text-slate-500">Pricing Mode:</span>{' '}
            <strong className="text-[#0D1A33]">
              {invoice.isGstInvoice
                ? invoice.taxMode === 'TAX_INCLUSIVE'
                  ? 'GST Inclusive'
                  : 'GST Exclusive'
                : 'Non-GST'}
            </strong>
          </div>
        </div>
      </div>

      {/* Line Items Table */}
      <div className="overflow-x-auto px-8 py-5">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="bg-[#0D1A33] text-white">
              <th className="rounded-l-lg px-3 py-2.5 font-semibold">#</th>
              <th className="px-3 py-2.5 font-semibold">Item / Service</th>
              <th className="px-3 py-2.5 font-semibold">HSN/SAC</th>
              <th className="px-3 py-2.5 text-right font-semibold">Qty</th>
              <th className="px-3 py-2.5 text-right font-semibold">Rate</th>
              <th className="px-3 py-2.5 text-right font-semibold">Disc</th>
              <th className="px-3 py-2.5 text-right font-semibold">Tax</th>
              <th className="rounded-r-lg px-3 py-2.5 text-right font-semibold">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {invoice.items.map((item, idx) => (
              <tr key={item.id || idx} className={isCompact ? 'text-[11px]' : ''}>
                <td className="px-3 py-3 text-slate-400">{idx + 1}</td>
                <td className="px-3 py-3">
                  <div className="font-semibold text-[#0D1A33]">{item.itemName}</div>
                  {item.itemDescription && (
                    <div className="text-[11px] text-slate-500">{item.itemDescription}</div>
                  )}
                </td>
                <td className="px-3 py-3 text-slate-500">{item.hsnSac || '-'}</td>
                <td className="px-3 py-3 text-right tabular-nums">
                  {Number(item.quantity)} {item.unit}
                </td>
                <td className="px-3 py-3 text-right tabular-nums">
                  {formatINR(item.unitPrice)}
                </td>
                <td className="px-3 py-3 text-right tabular-nums text-slate-500">
                  {formatINR(item.discountAmount)}
                </td>
                <td className="px-3 py-3 text-right tabular-nums">
                  {Number(item.taxRate)}% ({formatINR(item.taxAmount)})
                </td>
                <td className="px-3 py-3 text-right font-semibold text-[#0D1A33] tabular-nums">
                  {formatINR(item.lineTotal)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Footer Totals & Bank */}
      <div className="grid grid-cols-1 gap-6 border-t border-slate-100 px-8 py-6 md:grid-cols-12">
        <div className="space-y-4 md:col-span-7">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Amount in Words
            </div>
            <div className="mt-1 text-xs font-semibold text-[#0D1A33]">
              {amountInWordsINR(invoice.grandTotal)}
            </div>
          </div>

          {(biz.bankName || biz.upiId) && (
            <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Bank & UPI Payment Details
              </div>
              {biz.bankName && (
                <div className="mt-1">
                  {biz.bankName} • A/C: <strong>{biz.bankAccountNumber || '-'}</strong> • IFSC:{' '}
                  <strong>{biz.bankIfsc || '-'}</strong>
                </div>
              )}
              {biz.upiId && (
                <div className="mt-0.5">
                  UPI ID: <strong className="text-[#0D1A33]">{biz.upiId}</strong>
                </div>
              )}
            </div>
          )}

          {invoice.notes && (
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Notes
              </div>
              <p className="mt-1 whitespace-pre-line text-xs text-slate-600">{invoice.notes}</p>
            </div>
          )}

          {invoice.terms && (
            <div>
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Terms & Conditions
              </div>
              <p className="mt-1 whitespace-pre-line text-[11px] text-slate-500">
                {invoice.terms}
              </p>
            </div>
          )}
        </div>

        <div className="space-y-2 text-xs md:col-span-5">
          <div className="flex justify-between text-slate-600">
            <span>Subtotal</span>
            <span className="tabular-nums">{formatINR(invoice.subtotal)}</span>
          </div>
          <div className="flex justify-between text-slate-600">
            <span>Discount</span>
            <span className="tabular-nums text-emerald-700">- {formatINR(invoice.discountTotal)}</span>
          </div>
          <div className="flex justify-between text-slate-600">
            <span>Taxable Value</span>
            <span className="tabular-nums">{formatINR(invoice.taxableTotal)}</span>
          </div>

          {invoice.isGstInvoice && Number(invoice.igstTotal) > 0 && (
            <div className="flex justify-between text-slate-600">
              <span>IGST</span>
              <span className="tabular-nums">{formatINR(invoice.igstTotal)}</span>
            </div>
          )}
          {invoice.isGstInvoice && Number(invoice.igstTotal) === 0 && (
            <>
              <div className="flex justify-between text-slate-600">
                <span>CGST</span>
                <span className="tabular-nums">{formatINR(invoice.cgstTotal)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>SGST</span>
                <span className="tabular-nums">{formatINR(invoice.sgstTotal)}</span>
              </div>
            </>
          )}
          {Number(invoice.roundOff) !== 0 && (
            <div className="flex justify-between text-slate-600">
              <span>Round Off</span>
              <span className="tabular-nums">{formatINR(invoice.roundOff)}</span>
            </div>
          )}

          <div className="flex justify-between rounded-xl bg-[#0D1A33] px-3.5 py-2.5 text-sm font-bold text-white">
            <span>Grand Total</span>
            <span className="tabular-nums">{formatINR(invoice.grandTotal)}</span>
          </div>

          {Number(invoice.creditedTotal) > 0 && (
            <div className="flex justify-between text-amber-700">
              <span>Credit Notes</span>
              <span className="tabular-nums">- {formatINR(invoice.creditedTotal)}</span>
            </div>
          )}

          <div className="flex justify-between text-slate-600">
            <span>Paid Amount</span>
            <span className="tabular-nums text-emerald-700">{formatINR(invoice.paidTotal)}</span>
          </div>

          <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold text-[#FF6A2B]">
            <span>Balance Due</span>
            <span className="tabular-nums">{formatINR(invoice.balanceDue)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
