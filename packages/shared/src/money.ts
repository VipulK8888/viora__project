import Decimal from 'decimal.js';

// Configure global Decimal precision & half-up rounding for financial consistency
Decimal.set({
  precision: 28,
  rounding: Decimal.ROUND_HALF_UP,
});

export type DiscountType = 'NONE' | 'PERCENT' | 'FLAT';
export type TaxMode = 'TAX_EXCLUSIVE' | 'TAX_INCLUSIVE';
export type InvoiceLifecycleStatus = 'DRAFT' | 'ISSUED' | 'CANCELLED';
export type InvoicePaymentStatus = 'UNPAID' | 'PARTIAL' | 'PAID' | 'CANCELLED';

export interface LineItemCalculationInput {
  productId?: string | null;
  itemName: string;
  itemDescription?: string | null;
  sku?: string | null;
  hsnSac?: string | null;
  unit?: string | null;
  quantity: number | string;
  unitPrice: number | string;
  discountType?: DiscountType;
  discountValue?: number | string;
  taxRate: number | string;
}

export interface InvoiceCalculationInput {
  items: LineItemCalculationInput[];
  isGstInvoice: boolean;
  isIntraState: boolean;
  taxMode?: TaxMode;
  invoiceDiscountType?: DiscountType;
  invoiceDiscountValue?: number | string;
  roundOffEnabled?: boolean;
}

export interface CalculatedLineItem {
  productId: string | null;
  itemName: string;
  itemDescription: string | null;
  sku: string | null;
  hsnSac: string | null;
  unit: string;
  quantity: string;
  unitPrice: string;
  discountType: DiscountType;
  discountValue: string;
  discountAmount: string;
  taxRate: string;
  taxableAmount: string;
  cgstRate: string;
  cgstAmount: string;
  sgstRate: string;
  sgstAmount: string;
  igstRate: string;
  igstAmount: string;
  taxAmount: string;
  lineTotal: string;
}

export interface CalculatedInvoiceTotals {
  items: CalculatedLineItem[];
  subtotal: string;
  discountTotal: string;
  invoiceDiscountType: DiscountType;
  invoiceDiscountValue: string;
  invoiceDiscountAmount: string;
  taxableTotal: string;
  cgstTotal: string;
  sgstTotal: string;
  igstTotal: string;
  taxTotal: string;
  roundOff: string;
  grandTotal: string;
}

export function round2(val: Decimal.Value): Decimal {
  return new Decimal(val).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function round3(val: Decimal.Value): Decimal {
  return new Decimal(val).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
}

export function toMoneyString(val: Decimal.Value): string {
  return round2(val).toFixed(2);
}

export function toMoneyNumber(val: Decimal.Value): number {
  return round2(val).toNumber();
}

function computeLineDiscount(
  gross: Decimal,
  discountType: DiscountType,
  discountValue: Decimal,
): Decimal {
  if (discountType === 'NONE' || discountValue.lte(0)) {
    return new Decimal(0);
  }
  if (discountType === 'PERCENT') {
    if (discountValue.gt(100)) {
      throw new Error('Line percentage discount cannot exceed 100%');
    }
    return round2(gross.mul(discountValue).div(100));
  }
  // FLAT
  if (discountValue.gt(gross)) {
    throw new Error('Line flat discount cannot exceed line gross amount');
  }
  return round2(discountValue);
}

function splitGstTax(
  taxAmount: Decimal,
  effectiveRate: Decimal,
  isGstInvoice: boolean,
  isIntraState: boolean,
): {
  cgstRate: Decimal;
  cgstAmount: Decimal;
  sgstRate: Decimal;
  sgstAmount: Decimal;
  igstRate: Decimal;
  igstAmount: Decimal;
} {
  if (!isGstInvoice || taxAmount.lte(0)) {
    return {
      cgstRate: new Decimal(0),
      cgstAmount: new Decimal(0),
      sgstRate: new Decimal(0),
      sgstAmount: new Decimal(0),
      igstRate: new Decimal(0),
      igstAmount: new Decimal(0),
    };
  }
  if (isIntraState) {
    const halfRate = effectiveRate.div(2).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
    const cgst = round2(taxAmount.div(2));
    // Guarantee cgst + sgst === taxAmount with zero rounding drift
    const sgst = round2(taxAmount.minus(cgst));
    return {
      cgstRate: halfRate,
      cgstAmount: cgst,
      sgstRate: halfRate,
      sgstAmount: sgst,
      igstRate: new Decimal(0),
      igstAmount: new Decimal(0),
    };
  }
  return {
    cgstRate: new Decimal(0),
    cgstAmount: new Decimal(0),
    sgstRate: new Decimal(0),
    sgstAmount: new Decimal(0),
    igstRate: round2(effectiveRate),
    igstAmount: taxAmount,
  };
}

export function calculateInvoiceTotals(
  input: InvoiceCalculationInput,
): CalculatedInvoiceTotals {
  if (!input.items || input.items.length === 0) {
    throw new Error('Invoice must include at least one line item');
  }

  const taxMode: TaxMode = input.taxMode ?? 'TAX_EXCLUSIVE';
  const invoiceDiscountType: DiscountType = input.invoiceDiscountType ?? 'NONE';
  const invoiceDiscountValue = new Decimal(input.invoiceDiscountValue ?? 0);

  if (invoiceDiscountValue.lt(0)) {
    throw new Error('Invoice discount cannot be negative');
  }

  // Pass 1: Base line calculations before optional invoice-level discount
  const intermediateLines = input.items.map((item) => {
    const qty = round3(item.quantity);
    const unitPrice = round2(item.unitPrice);
    const rate = input.isGstInvoice ? round2(item.taxRate) : new Decimal(0);
    const dType: DiscountType = item.discountType ?? 'NONE';
    const dVal = new Decimal(item.discountValue ?? 0);

    if (qty.lte(0)) {
      throw new Error(`Quantity must be greater than zero for "${item.itemName}"`);
    }
    if (unitPrice.lt(0)) {
      throw new Error(`Unit price cannot be negative for "${item.itemName}"`);
    }
    if (rate.lt(0) || rate.gt(100)) {
      throw new Error(`Tax rate must be between 0 and 100 for "${item.itemName}"`);
    }
    if (dVal.lt(0)) {
      throw new Error(`Discount cannot be negative for "${item.itemName}"`);
    }

    const gross = round2(qty.mul(unitPrice));
    const lineDiscount = computeLineDiscount(gross, dType, dVal);
    const netAfterLineDiscount = round2(gross.minus(lineDiscount));

    return {
      raw: item,
      qty,
      unitPrice,
      rate,
      dType,
      dVal,
      gross,
      lineDiscount,
      netAfterLineDiscount,
    };
  });

  const subtotal = intermediateLines.reduce(
    (sum, line) => sum.plus(line.gross),
    new Decimal(0),
  );
  const totalLineDiscounts = intermediateLines.reduce(
    (sum, line) => sum.plus(line.lineDiscount),
    new Decimal(0),
  );
  const sumAfterLineDiscounts = intermediateLines.reduce(
    (sum, line) => sum.plus(line.netAfterLineDiscount),
    new Decimal(0),
  );

  // Invoice-level discount (applied on pre-tax net in exclusive mode, or gross net in inclusive mode)
  let invoiceDiscountAmount = new Decimal(0);
  if (invoiceDiscountType === 'PERCENT' && invoiceDiscountValue.gt(0)) {
    if (invoiceDiscountValue.gt(100)) {
      throw new Error('Invoice discount percentage cannot exceed 100%');
    }
    invoiceDiscountAmount = round2(
      sumAfterLineDiscounts.mul(invoiceDiscountValue).div(100),
    );
  } else if (invoiceDiscountType === 'FLAT' && invoiceDiscountValue.gt(0)) {
    if (invoiceDiscountValue.gt(sumAfterLineDiscounts)) {
      throw new Error('Invoice discount cannot exceed subtotal after line discounts');
    }
    invoiceDiscountAmount = round2(invoiceDiscountValue);
  }

  // Deterministic Largest Remainder (Hamilton) allocation in integer paise with per-line cap.
  // Guarantees: 0 <= allocated[i] <= line.netAfterLineDiscount, and sum(allocated) === invoiceDiscountAmount.
  const totalDiscountPaise = invoiceDiscountAmount.mul(100).round();
  const sumEligiblePaise = sumAfterLineDiscounts.mul(100).round();
  const allocatedPaisePerLine: Decimal[] = intermediateLines.map(() => new Decimal(0));

  if (totalDiscountPaise.gt(0) && sumEligiblePaise.gt(0)) {
    const capsPaise = intermediateLines.map((l) => l.netAfterLineDiscount.mul(100).round());
    const remainders: Array<{ idx: number; frac: Decimal }> = [];
    let allocatedSum = new Decimal(0);

    for (let i = 0; i < intermediateLines.length; i++) {
      const cap = capsPaise[i]!;
      if (cap.lte(0)) {
        allocatedPaisePerLine[i] = new Decimal(0);
        remainders.push({ idx: i, frac: new Decimal(-1) });
        continue;
      }
      const exact = totalDiscountPaise.mul(cap).div(sumEligiblePaise);
      const floored = Decimal.min(cap, exact.floor());
      allocatedPaisePerLine[i] = floored;
      allocatedSum = allocatedSum.plus(floored);
      remainders.push({ idx: i, frac: exact.minus(floored) });
    }

    let leftPaise = totalDiscountPaise.minus(allocatedSum).toNumber();
    if (leftPaise > 0) {
      remainders.sort((a, b) => {
        const diff = b.frac.comparedTo(a.frac);
        return diff !== 0 ? diff : a.idx - b.idx;
      });
      for (const entry of remainders) {
        if (leftPaise <= 0) break;
        const cap = capsPaise[entry.idx]!;
        if (allocatedPaisePerLine[entry.idx]!.lt(cap)) {
          allocatedPaisePerLine[entry.idx] = allocatedPaisePerLine[entry.idx]!.plus(1);
          leftPaise -= 1;
        }
      }
    }
  }

  const calculatedItems: CalculatedLineItem[] = intermediateLines.map((line, idx) => {
    const allocatedInvDiscount = allocatedPaisePerLine[idx]!.div(100);

    const netAfterAllDiscounts = round2(
      line.netAfterLineDiscount.minus(allocatedInvDiscount),
    );

    let taxableAmount: Decimal;
    let taxAmount: Decimal;
    let lineTotal: Decimal;

    if (taxMode === 'TAX_INCLUSIVE') {
      if (input.isGstInvoice && line.rate.gt(0)) {
        taxableAmount = round2(
          netAfterAllDiscounts.div(new Decimal(1).plus(line.rate.div(100))),
        );
        taxAmount = round2(netAfterAllDiscounts.minus(taxableAmount));
      } else {
        taxableAmount = netAfterAllDiscounts;
        taxAmount = new Decimal(0);
      }
      lineTotal = netAfterAllDiscounts;
    } else {
      taxableAmount = netAfterAllDiscounts;
      taxAmount = input.isGstInvoice
        ? round2(taxableAmount.mul(line.rate).div(100))
        : new Decimal(0);
      lineTotal = round2(taxableAmount.plus(taxAmount));
    }

    const split = splitGstTax(
      taxAmount,
      line.rate,
      input.isGstInvoice,
      input.isIntraState,
    );

    return {
      productId: line.raw.productId ?? null,
      itemName: line.raw.itemName,
      itemDescription: line.raw.itemDescription ?? null,
      sku: line.raw.sku ?? null,
      hsnSac: line.raw.hsnSac ?? null,
      unit: line.raw.unit?.trim() || 'Nos',
      quantity: line.qty.toFixed(3),
      unitPrice: line.unitPrice.toFixed(2),
      discountType: line.dType,
      discountValue: round2(line.dVal).toFixed(2),
      discountAmount: line.lineDiscount.toFixed(2),
      taxRate: line.rate.toFixed(2),
      taxableAmount: taxableAmount.toFixed(2),
      cgstRate: split.cgstRate.toFixed(2),
      cgstAmount: split.cgstAmount.toFixed(2),
      sgstRate: split.sgstRate.toFixed(2),
      sgstAmount: split.sgstAmount.toFixed(2),
      igstRate: split.igstRate.toFixed(2),
      igstAmount: split.igstAmount.toFixed(2),
      taxAmount: taxAmount.toFixed(2),
      lineTotal: lineTotal.toFixed(2),
    };
  });

  const taxableTotal = calculatedItems.reduce(
    (s, item) => s.plus(item.taxableAmount),
    new Decimal(0),
  );
  const cgstTotal = calculatedItems.reduce(
    (s, item) => s.plus(item.cgstAmount),
    new Decimal(0),
  );
  const sgstTotal = calculatedItems.reduce(
    (s, item) => s.plus(item.sgstAmount),
    new Decimal(0),
  );
  const igstTotal = calculatedItems.reduce(
    (s, item) => s.plus(item.igstAmount),
    new Decimal(0),
  );
  const taxTotal = calculatedItems.reduce(
    (s, item) => s.plus(item.taxAmount),
    new Decimal(0),
  );
  const rawGrandTotal = round2(taxableTotal.plus(taxTotal));

  let roundOff = new Decimal(0);
  let grandTotal = rawGrandTotal;
  if (input.roundOffEnabled) {
    grandTotal = rawGrandTotal.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
    roundOff = round2(grandTotal.minus(rawGrandTotal));
  }

  const discountTotal = round2(totalLineDiscounts.plus(invoiceDiscountAmount));

  return {
    items: calculatedItems,
    subtotal: round2(subtotal).toFixed(2),
    discountTotal: discountTotal.toFixed(2),
    invoiceDiscountType,
    invoiceDiscountValue: round2(invoiceDiscountValue).toFixed(2),
    invoiceDiscountAmount: invoiceDiscountAmount.toFixed(2),
    taxableTotal: round2(taxableTotal).toFixed(2),
    cgstTotal: round2(cgstTotal).toFixed(2),
    sgstTotal: round2(sgstTotal).toFixed(2),
    igstTotal: round2(igstTotal).toFixed(2),
    taxTotal: round2(taxTotal).toFixed(2),
    roundOff: roundOff.toFixed(2),
    grandTotal: round2(grandTotal).toFixed(2),
  };
}

export interface DerivePaymentMetricsInput {
  grandTotal: Decimal.Value;
  creditedTotal: Decimal.Value;
  paidTotal: Decimal.Value;
  reversedTotal?: Decimal.Value;
  status: InvoiceLifecycleStatus;
  dueDate: Date | string;
  asOfDate?: Date;
}

export interface DerivedPaymentMetrics {
  netPayable: string;
  netPaid: string;
  balanceDue: string;
  paymentStatus: InvoicePaymentStatus;
  isOverdue: boolean;
}

export function derivePaymentMetrics(
  input: DerivePaymentMetricsInput,
): DerivedPaymentMetrics {
  const grand = round2(input.grandTotal);
  const credited = round2(input.creditedTotal);
  const paid = round2(input.paidTotal);
  const reversed = round2(input.reversedTotal ?? 0);

  const netPayable = Decimal.max(new Decimal(0), round2(grand.minus(credited)));
  const netPaid = Decimal.max(new Decimal(0), round2(paid.minus(reversed)));
  const balanceDue =
    input.status === 'CANCELLED'
      ? new Decimal(0)
      : Decimal.max(new Decimal(0), round2(netPayable.minus(netPaid)));

  let paymentStatus: InvoicePaymentStatus;
  if (input.status === 'CANCELLED') {
    paymentStatus = 'CANCELLED';
  } else if (netPayable.eq(0)) {
    paymentStatus = 'PAID';
  } else if (netPaid.lte(0)) {
    paymentStatus = 'UNPAID';
  } else if (netPaid.lt(netPayable)) {
    paymentStatus = 'PARTIAL';
  } else {
    paymentStatus = 'PAID';
  }

  const due = typeof input.dueDate === 'string' ? new Date(input.dueDate) : input.dueDate;
  if (Number.isNaN(due.getTime())) {
    throw new Error('Invalid due date');
  }
  const now = input.asOfDate ?? new Date();
  const dueDay = new Date(Date.UTC(due.getUTCFullYear(), due.getUTCMonth(), due.getUTCDate()));
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));

  const isOverdue =
    input.status === 'ISSUED' && balanceDue.gt(0) && dueDay.getTime() < today.getTime();

  return {
    netPayable: netPayable.toFixed(2),
    netPaid: netPaid.toFixed(2),
    balanceDue: balanceDue.toFixed(2),
    paymentStatus,
    isOverdue,
  };
}

export function getIndianFinancialYear(
  date: Date = new Date(),
  rule: 'APRIL_MARCH' | 'CALENDAR' = 'APRIL_MARCH',
): string {
  const year = date.getUTCFullYear();
  if (rule === 'CALENDAR') {
    return `${year}`;
  }
  const month = date.getUTCMonth() + 1; // 1..12
  const startYear = month >= 4 ? year : year - 1;
  const endShort = String((startYear + 1) % 100).padStart(2, '0');
  return `${startYear}-${endShort}`;
}

export function formatINR(value: Decimal.Value): string {
  const num = toMoneyNumber(value);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

function twoDigitsToWords(n: number): string {
  if (n < 20) return ONES[n] ?? '';
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  return `${TENS[tens] ?? ''}${ones ? ` ${ONES[ones] ?? ''}` : ''}`.trim();
}

function integerToIndianWords(n: number): string {
  if (n === 0) return 'Zero';
  const crore = Math.floor(n / 10000000);
  const lakh = Math.floor((n % 10000000) / 100000);
  const thousand = Math.floor((n % 100000) / 1000);
  const hundred = Math.floor((n % 1000) / 100);
  const rest = n % 100;

  const parts: string[] = [];
  if (crore > 0) parts.push(`${integerToIndianWords(crore)} Crore`);
  if (lakh > 0) parts.push(`${twoDigitsToWords(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${twoDigitsToWords(thousand)} Thousand`);
  if (hundred > 0) parts.push(`${ONES[hundred] ?? ''} Hundred`);
  if (rest > 0) parts.push(twoDigitsToWords(rest));
  return parts.join(' ').trim();
}

export function amountInWordsINR(value: Decimal.Value): string {
  const rounded = round2(value);
  const isNeg = rounded.lt(0);
  const d = rounded.abs();
  const rupees = d.floor().toNumber();
  const paise = d.minus(rupees).mul(100).round().toNumber();
  const prefix = isNeg ? 'Minus ' : '';
  const rupeePart = `${prefix}Rupees ${integerToIndianWords(rupees)}`;
  if (paise > 0) {
    return `${rupeePart} and ${twoDigitsToWords(paise)} Paise Only`;
  }
  return `${rupeePart} Only`;
}
