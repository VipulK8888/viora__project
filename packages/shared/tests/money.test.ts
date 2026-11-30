import { describe, expect, it } from 'vitest';
import {
  amountInWordsINR,
  calculateInvoiceTotals,
  derivePaymentMetrics,
  extractStateFromGstin,
  getIndianFinancialYear,
  isIntraStateSupply,
} from '../src/index.js';

describe('Viora Bills Financial Engine', () => {
  it('matches exact PRD Section 06 tax-exclusive calculation fixture (2 x 500, discount 100, 18% GST = 1062)', () => {
    const result = calculateInvoiceTotals({
      isGstInvoice: true,
      isIntraState: true,
      taxMode: 'TAX_EXCLUSIVE',
      items: [
        {
          itemName: 'Premium Billing Package',
          quantity: 2,
          unitPrice: 500,
          discountType: 'FLAT',
          discountValue: 100,
          taxRate: 18,
        },
      ],
    });

    expect(result.subtotal).toBe('1000.00');
    expect(result.discountTotal).toBe('100.00');
    expect(result.taxableTotal).toBe('900.00');
    expect(result.cgstTotal).toBe('81.00');
    expect(result.sgstTotal).toBe('81.00');
    expect(result.igstTotal).toBe('0.00');
    expect(result.taxTotal).toBe('162.00');
    expect(result.grandTotal).toBe('1062.00');

    const partial = derivePaymentMetrics({
      grandTotal: result.grandTotal,
      creditedTotal: 0,
      paidTotal: 600,
      status: 'ISSUED',
      dueDate: '2099-12-31',
    });

    expect(partial.balanceDue).toBe('462.00');
    expect(partial.paymentStatus).toBe('PARTIAL');
    expect(partial.isOverdue).toBe(false);
  });

  it('splits inter-state GST strictly into IGST without CGST/SGST', () => {
    const result = calculateInvoiceTotals({
      isGstInvoice: true,
      isIntraState: false,
      items: [
        {
          itemName: 'Cloud Server Setup',
          quantity: 1,
          unitPrice: 15000,
          taxRate: 18,
        },
      ],
    });

    expect(result.taxableTotal).toBe('15000.00');
    expect(result.cgstTotal).toBe('0.00');
    expect(result.sgstTotal).toBe('0.00');
    expect(result.igstTotal).toBe('2700.00');
    expect(result.grandTotal).toBe('17700.00');
  });

  it('charges zero GST when business or invoice is in non-GST mode', () => {
    const result = calculateInvoiceTotals({
      isGstInvoice: false,
      isIntraState: true,
      items: [
        {
          itemName: 'Consulting Retainer',
          quantity: 3,
          unitPrice: 2000,
          discountType: 'PERCENT',
          discountValue: 10,
          taxRate: 18,
        },
      ],
    });

    expect(result.subtotal).toBe('6000.00');
    expect(result.discountTotal).toBe('600.00');
    expect(result.taxableTotal).toBe('5400.00');
    expect(result.taxTotal).toBe('0.00');
    expect(result.grandTotal).toBe('5400.00');
  });

  it('handles tax-inclusive pricing accurately without rounding drift', () => {
    const result = calculateInvoiceTotals({
      isGstInvoice: true,
      isIntraState: true,
      taxMode: 'TAX_INCLUSIVE',
      items: [
        {
          itemName: 'POS Hardware Terminal',
          quantity: 1,
          unitPrice: 1180,
          taxRate: 18,
        },
      ],
    });

    expect(result.taxableTotal).toBe('1000.00');
    expect(result.cgstTotal).toBe('90.00');
    expect(result.sgstTotal).toBe('90.00');
    expect(result.taxTotal).toBe('180.00');
    expect(result.grandTotal).toBe('1180.00');
  });

  it('guarantees CGST + SGST === line tax even on odd paise amounts', () => {
    const result = calculateInvoiceTotals({
      isGstInvoice: true,
      isIntraState: true,
      items: [
        {
          itemName: 'Odd Tax Item',
          quantity: 1,
          unitPrice: 100.2,
          taxRate: 5,
        },
      ],
    });

    const cgst = Number(result.cgstTotal);
    const sgst = Number(result.sgstTotal);
    const totalTax = Number(result.taxTotal);
    expect(Number((cgst + sgst).toFixed(2))).toBe(totalTax);
    expect(result.taxTotal).toBe('5.01');
  });

  it('distributes invoice-level flat discount accurately', () => {
    const result = calculateInvoiceTotals({
      isGstInvoice: true,
      isIntraState: true,
      invoiceDiscountType: 'FLAT',
      invoiceDiscountValue: 100,
      items: [
        {
          itemName: 'Item A',
          quantity: 2,
          unitPrice: 500,
          taxRate: 18,
        },
      ],
    });

    expect(result.discountTotal).toBe('100.00');
    expect(result.taxableTotal).toBe('900.00');
    expect(result.taxTotal).toBe('162.00');
    expect(result.grandTotal).toBe('1062.00');
  });

  it('derives overdue, credit-adjusted, and reversed payment balances correctly', () => {
    const metrics = derivePaymentMetrics({
      grandTotal: 1000,
      creditedTotal: 200,
      paidTotal: 500,
      reversedTotal: 100,
      status: 'ISSUED',
      dueDate: '2025-01-01',
      asOfDate: new Date('2026-11-30T10:00:00Z'),
    });

    expect(metrics.netPayable).toBe('800.00');
    expect(metrics.netPaid).toBe('400.00');
    expect(metrics.balanceDue).toBe('400.00');
    expect(metrics.paymentStatus).toBe('PARTIAL');
    expect(metrics.isOverdue).toBe(true);
  });

  it('computes Indian financial year, state code extraction, and INR words', () => {
    expect(getIndianFinancialYear(new Date('2026-11-30T00:00:00Z'))).toBe('2026-27');
    expect(getIndianFinancialYear(new Date('2026-02-15T00:00:00Z'))).toBe('2025-26');
    expect(extractStateFromGstin('27AABCV1234F1Z5')?.name).toBe('Maharashtra');
    expect(isIntraStateSupply('27', '27')).toBe(true);
    expect(isIntraStateSupply('27', '29')).toBe(false);
    expect(amountInWordsINR(1062.5)).toBe('Rupees One Thousand Sixty Two and Fifty Paise Only');
  });
});
