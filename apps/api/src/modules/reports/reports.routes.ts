import { Router } from 'express';
import Decimal from 'decimal.js';
import { PERMISSIONS, derivePaymentMetrics } from '@viora/shared';
import { prisma } from '../../lib/prisma.js';
import { generateSalesReportPdfBuffer } from '../../lib/pdf.js';
import { parseOptionalDate } from '../../lib/query.js';
import {
  authenticateSession,
  requireActiveBusiness,
  requirePermission,
} from '../../middleware/auth.js';

export const reportsRouter = Router();

reportsRouter.use(authenticateSession, requireActiveBusiness);

function parseDateRange(fromParam?: unknown, toParam?: unknown) {
  const to = parseOptionalDate(toParam, 'to') ?? new Date();
  to.setUTCHours(23, 59, 59, 999);
  const from =
    parseOptionalDate(fromParam, 'from') ??
    new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth() - 5, 1));
  from.setUTCHours(0, 0, 0, 0);
  return { from, to };
}

// Dashboard KPIs & Trends (Excludes Drafts and Cancelled from Sales!)
reportsRouter.get('/dashboard', requirePermission(PERMISSIONS.REPORTS_VIEW), async (req, res, next) => {
  try {
    const businessId = req.auth!.activeBusinessId!;
    const { from, to } = parseDateRange(req.query.from, req.query.to);

    const [
      issuedInvoices,
      draftCount,
      payments,
      lowStockProducts,
      recentInvoices,
      allOpenInvoices,
    ] = await Promise.all([
      prisma.invoice.findMany({
        where: {
          businessId,
          status: 'ISSUED',
          issueDate: { gte: from, lte: to },
        },
        include: {
          customer: { select: { id: true, name: true, companyName: true } },
        },
        orderBy: { issueDate: 'desc' },
      }),
      prisma.invoice.count({ where: { businessId, status: 'DRAFT' } }),
      prisma.payment.findMany({
        where: {
          businessId,
          paymentDate: { gte: from, lte: to },
        },
      }),
      prisma.product.findMany({
        where: { businessId, isArchived: false, trackStock: true },
      }),
      prisma.invoice.findMany({
        where: { businessId },
        include: {
          customer: { select: { id: true, name: true, companyName: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 6,
      }),
      prisma.invoice.findMany({
        where: {
          businessId,
          status: 'ISSUED',
          balanceDue: { gt: 0 },
        },
        include: {
          customer: { select: { id: true, name: true, companyName: true } },
        },
        orderBy: { dueDate: 'asc' },
      }),
    ]);

    let grossSales = new Decimal(0);
    let creditedTotal = new Decimal(0);
    let taxTotal = new Decimal(0);
    let paidAgainstRange = new Decimal(0);

    const monthlyMap = new Map<
      string,
      { period: string; sales: Decimal; collected: Decimal; count: number }
    >();

    for (const inv of issuedInvoices) {
      grossSales = grossSales.plus(inv.grandTotal.toString());
      creditedTotal = creditedTotal.plus(inv.creditedTotal.toString());
      taxTotal = taxTotal.plus(inv.taxTotal.toString());
      paidAgainstRange = paidAgainstRange.plus(inv.paidTotal.toString());

      const period = inv.issueDate.toISOString().slice(0, 7);
      const bucket = monthlyMap.get(period) ?? {
        period,
        sales: new Decimal(0),
        collected: new Decimal(0),
        count: 0,
      };
      bucket.sales = bucket.sales.plus(inv.grandTotal.toString()).minus(inv.creditedTotal.toString());
      bucket.count += 1;
      monthlyMap.set(period, bucket);
    }

    let periodNetCollections = new Decimal(0);
    for (const pay of payments) {
      const net = new Decimal(pay.amount.toString()).minus(pay.reversedAmount.toString());
      periodNetCollections = periodNetCollections.plus(net);
      const period = pay.paymentDate.toISOString().slice(0, 7);
      const bucket = monthlyMap.get(period) ?? {
        period,
        sales: new Decimal(0),
        collected: new Decimal(0),
        count: 0,
      };
      bucket.collected = bucket.collected.plus(net);
      monthlyMap.set(period, bucket);
    }

    let totalOutstanding = new Decimal(0);
    const overdueInvoices: Array<{
      id: string;
      invoiceNumber: string | null;
      customerName: string;
      dueDate: Date;
      balanceDue: string;
    }> = [];

    for (const openInv of allOpenInvoices) {
      totalOutstanding = totalOutstanding.plus(openInv.balanceDue.toString());
      const derived = derivePaymentMetrics({
        grandTotal: openInv.grandTotal.toString(),
        creditedTotal: openInv.creditedTotal.toString(),
        paidTotal: openInv.paidTotal.toString(),
        status: openInv.status,
        dueDate: openInv.dueDate,
      });
      if (derived.isOverdue) {
        overdueInvoices.push({
          id: openInv.id,
          invoiceNumber: openInv.invoiceNumber,
          customerName: openInv.customer.companyName || openInv.customer.name,
          dueDate: openInv.dueDate,
          balanceDue: openInv.balanceDue.toFixed(2),
        });
      }
    }

    const netSales = grossSales.minus(creditedTotal);

    const trends = Array.from(monthlyMap.values())
      .sort((a, b) => a.period.localeCompare(b.period))
      .map((t) => ({
        period: t.period,
        sales: t.sales.toNumber(),
        collected: t.collected.toNumber(),
        invoiceCount: t.count,
      }));

    const lowStockAlerts = lowStockProducts
      .filter((p) => Number(p.stockQuantity) <= Number(p.lowStockThreshold))
      .map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        stockQuantity: Number(p.stockQuantity),
        lowStockThreshold: Number(p.lowStockThreshold),
      }));

    res.json({
      range: { from: from.toISOString(), to: to.toISOString() },
      kpis: {
        totalSales: netSales.toFixed(2),
        grossSales: grossSales.toFixed(2),
        creditedTotal: creditedTotal.toFixed(2),
        taxTotal: taxTotal.toFixed(2),
        invoiceCount: issuedInvoices.length,
        draftCount,
        paidAmount: periodNetCollections.toFixed(2),
        pendingAmount: totalOutstanding.toFixed(2),
        overdueCount: overdueInvoices.length,
      },
      trends,
      overdueInvoices: overdueInvoices.slice(0, 8),
      lowStockAlerts,
      recentInvoices: recentInvoices.map((r) => ({
        id: r.id,
        invoiceNumber: r.invoiceNumber,
        customerName: r.customer.companyName || r.customer.name,
        status: r.status,
        paymentStatus: r.paymentStatus,
        issueDate: r.issueDate,
        grandTotal: r.grandTotal.toFixed(2),
        balanceDue: r.balanceDue.toFixed(2),
      })),
    });
  } catch (err) {
    next(err);
  }
});

// Sales Records (Daily / Monthly + GST Breakdown + Customer Dues)
reportsRouter.get('/sales', requirePermission(PERMISSIONS.REPORTS_VIEW), async (req, res, next) => {
  try {
    const businessId = req.auth!.activeBusinessId!;
    const granularity = String(req.query.granularity ?? 'monthly').toLowerCase();
    const { from, to } = parseDateRange(req.query.from, req.query.to);

    const [invoices, payments] = await Promise.all([
      prisma.invoice.findMany({
        where: {
          businessId,
          status: 'ISSUED',
          issueDate: { gte: from, lte: to },
        },
        include: {
          items: true,
          customer: { select: { id: true, name: true, companyName: true, gstin: true } },
        },
        orderBy: { issueDate: 'asc' },
      }),
      prisma.payment.findMany({
        where: {
          businessId,
          paymentDate: { gte: from, lte: to },
        },
      }),
    ]);

    const periodBuckets = new Map<
      string,
      {
        period: string;
        invoiceCount: number;
        taxable: Decimal;
        cgst: Decimal;
        sgst: Decimal;
        igst: Decimal;
        tax: Decimal;
        credited: Decimal;
        totalSales: Decimal;
        collected: Decimal;
      }
    >();

    const hsnBuckets = new Map<
      string,
      { hsnSac: string; taxable: Decimal; cgst: Decimal; sgst: Decimal; igst: Decimal; total: Decimal }
    >();

    const customerDuesMap = new Map<
      string,
      {
        customerId: string;
        customerName: string;
        gstin: string | null;
        invoiceCount: number;
        billed: Decimal;
        paid: Decimal;
        balanceDue: Decimal;
      }
    >();

    let grossSales = new Decimal(0);
    let taxTotal = new Decimal(0);
    let creditedTotal = new Decimal(0);
    let outstandingTotal = new Decimal(0);

    for (const inv of invoices) {
      const key =
        granularity === 'daily'
          ? inv.issueDate.toISOString().slice(0, 10)
          : inv.issueDate.toISOString().slice(0, 7);

      const b = periodBuckets.get(key) ?? {
        period: key,
        invoiceCount: 0,
        taxable: new Decimal(0),
        cgst: new Decimal(0),
        sgst: new Decimal(0),
        igst: new Decimal(0),
        tax: new Decimal(0),
        credited: new Decimal(0),
        totalSales: new Decimal(0),
        collected: new Decimal(0),
      };

      b.invoiceCount += 1;
      b.taxable = b.taxable.plus(inv.taxableTotal.toString());
      b.cgst = b.cgst.plus(inv.cgstTotal.toString());
      b.sgst = b.sgst.plus(inv.sgstTotal.toString());
      b.igst = b.igst.plus(inv.igstTotal.toString());
      b.tax = b.tax.plus(inv.taxTotal.toString());
      b.credited = b.credited.plus(inv.creditedTotal.toString());
      b.totalSales = b.totalSales
        .plus(inv.grandTotal.toString())
        .minus(inv.creditedTotal.toString());
      periodBuckets.set(key, b);

      grossSales = grossSales.plus(inv.grandTotal.toString());
      taxTotal = taxTotal.plus(inv.taxTotal.toString());
      creditedTotal = creditedTotal.plus(inv.creditedTotal.toString());
      outstandingTotal = outstandingTotal.plus(inv.balanceDue.toString());

      for (const item of inv.items) {
        const hsn = item.hsnSac || 'UNSPECIFIED';
        const hb = hsnBuckets.get(hsn) ?? {
          hsnSac: hsn,
          taxable: new Decimal(0),
          cgst: new Decimal(0),
          sgst: new Decimal(0),
          igst: new Decimal(0),
          total: new Decimal(0),
        };
        hb.taxable = hb.taxable.plus(item.taxableAmount.toString());
        hb.cgst = hb.cgst.plus(item.cgstAmount.toString());
        hb.sgst = hb.sgst.plus(item.sgstAmount.toString());
        hb.igst = hb.igst.plus(item.igstAmount.toString());
        hb.total = hb.total.plus(item.lineTotal.toString());
        hsnBuckets.set(hsn, hb);
      }

      const cd = customerDuesMap.get(inv.customerId) ?? {
        customerId: inv.customerId,
        customerName: inv.customer.companyName || inv.customer.name,
        gstin: inv.customer.gstin,
        invoiceCount: 0,
        billed: new Decimal(0),
        paid: new Decimal(0),
        balanceDue: new Decimal(0),
      };
      cd.invoiceCount += 1;
      cd.billed = cd.billed.plus(inv.grandTotal.toString()).minus(inv.creditedTotal.toString());
      cd.paid = cd.paid.plus(inv.paidTotal.toString());
      cd.balanceDue = cd.balanceDue.plus(inv.balanceDue.toString());
      customerDuesMap.set(inv.customerId, cd);
    }

    let collectedTotal = new Decimal(0);
    for (const pay of payments) {
      const net = new Decimal(pay.amount.toString()).minus(pay.reversedAmount.toString());
      collectedTotal = collectedTotal.plus(net);
      const key =
        granularity === 'daily'
          ? pay.paymentDate.toISOString().slice(0, 10)
          : pay.paymentDate.toISOString().slice(0, 7);
      const b = periodBuckets.get(key) ?? {
        period: key,
        invoiceCount: 0,
        taxable: new Decimal(0),
        cgst: new Decimal(0),
        sgst: new Decimal(0),
        igst: new Decimal(0),
        tax: new Decimal(0),
        credited: new Decimal(0),
        totalSales: new Decimal(0),
        collected: new Decimal(0),
      };
      b.collected = b.collected.plus(net);
      periodBuckets.set(key, b);
    }

    res.json({
      range: { from: from.toISOString(), to: to.toISOString(), granularity },
      totals: {
        invoiceCount: invoices.length,
        grossSales: grossSales.toFixed(2),
        netSales: grossSales.minus(creditedTotal).toFixed(2),
        taxTotal: taxTotal.toFixed(2),
        creditedTotal: creditedTotal.toFixed(2),
        collectedTotal: collectedTotal.toFixed(2),
        outstandingTotal: outstandingTotal.toFixed(2),
      },
      rows: Array.from(periodBuckets.values())
        .sort((a, b) => a.period.localeCompare(b.period))
        .map((r) => ({
          period: r.period,
          invoiceCount: r.invoiceCount,
          taxable: r.taxable.toFixed(2),
          cgst: r.cgst.toFixed(2),
          sgst: r.sgst.toFixed(2),
          igst: r.igst.toFixed(2),
          tax: r.tax.toFixed(2),
          credited: r.credited.toFixed(2),
          totalSales: r.totalSales.toFixed(2),
          collected: r.collected.toFixed(2),
        })),
      hsnSummary: Array.from(hsnBuckets.values()).map((h) => ({
        hsnSac: h.hsnSac,
        taxable: h.taxable.toFixed(2),
        cgst: h.cgst.toFixed(2),
        sgst: h.sgst.toFixed(2),
        igst: h.igst.toFixed(2),
        total: h.total.toFixed(2),
      })),
      customerDues: Array.from(customerDuesMap.values())
        .sort((a, b) => b.balanceDue.comparedTo(a.balanceDue))
        .map((c) => ({
          customerId: c.customerId,
          customerName: c.customerName,
          gstin: c.gstin,
          invoiceCount: c.invoiceCount,
          billed: c.billed.toFixed(2),
          paid: c.paid.toFixed(2),
          balanceDue: c.balanceDue.toFixed(2),
        })),
    });
  } catch (err) {
    next(err);
  }
});

// CSV Export (U15)
reportsRouter.get('/sales/export.csv', requirePermission(PERMISSIONS.REPORTS_EXPORT), async (req, res, next) => {
  try {
    const businessId = req.auth!.activeBusinessId!;
    const { from, to } = parseDateRange(req.query.from, req.query.to);

    const invoices = await prisma.invoice.findMany({
      where: { businessId, status: 'ISSUED', issueDate: { gte: from, lte: to } },
      include: { customer: true },
      orderBy: { issueDate: 'asc' },
    });

    const header = [
      'Invoice Number',
      'Issue Date',
      'Due Date',
      'Customer',
      'Customer GSTIN',
      'Place of Supply',
      'Taxable',
      'CGST',
      'SGST',
      'IGST',
      'Grand Total',
      'Credited',
      'Paid',
      'Balance Due',
      'Payment Status',
    ].join(',');

    const escapeCsv = (val: string | null | undefined) => {
      let s = String(val ?? '');
      if (/^[=+\-@\t\r]/.test(s)) {
        s = `'${s}`;
      }
      return `"${s.replace(/"/g, '""')}"`;
    };

    const lines = invoices.map((inv) =>
      [
        escapeCsv(inv.invoiceNumber),
        inv.issueDate.toISOString().slice(0, 10),
        inv.dueDate.toISOString().slice(0, 10),
        escapeCsv(inv.customer.companyName || inv.customer.name),
        escapeCsv(inv.customer.gstin),
        escapeCsv(inv.placeOfSupplyName),
        inv.taxableTotal.toFixed(2),
        inv.cgstTotal.toFixed(2),
        inv.sgstTotal.toFixed(2),
        inv.igstTotal.toFixed(2),
        inv.grandTotal.toFixed(2),
        inv.creditedTotal.toFixed(2),
        inv.paidTotal.toFixed(2),
        inv.balanceDue.toFixed(2),
        inv.paymentStatus,
      ].join(','),
    );

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="viora-sales-report.csv"');
    res.send([header, ...lines].join('\n'));
  } catch (err) {
    next(err);
  }
});

// PDF Export (U15)
reportsRouter.get('/sales/export.pdf', requirePermission(PERMISSIONS.REPORTS_EXPORT), async (req, res, next) => {
  try {
    const businessId = req.auth!.activeBusinessId!;
    const { from, to } = parseDateRange(req.query.from, req.query.to);

    const [business, invoices, payments] = await Promise.all([
      prisma.business.findUnique({ where: { id: businessId } }),
      prisma.invoice.findMany({
        where: { businessId, status: 'ISSUED', issueDate: { gte: from, lte: to } },
        orderBy: { issueDate: 'asc' },
      }),
      prisma.payment.findMany({
        where: { businessId, paymentDate: { gte: from, lte: to } },
      }),
    ]);

    const buckets = new Map<
      string,
      { period: string; count: number; taxable: Decimal; tax: Decimal; sales: Decimal; collected: Decimal }
    >();

    let grossSales = new Decimal(0);
    let taxTotal = new Decimal(0);
    let creditedTotal = new Decimal(0);
    let outstandingTotal = new Decimal(0);

    for (const inv of invoices) {
      const p = inv.issueDate.toISOString().slice(0, 7);
      const b = buckets.get(p) ?? {
        period: p,
        count: 0,
        taxable: new Decimal(0),
        tax: new Decimal(0),
        sales: new Decimal(0),
        collected: new Decimal(0),
      };
      b.count += 1;
      b.taxable = b.taxable.plus(inv.taxableTotal.toString());
      b.tax = b.tax.plus(inv.taxTotal.toString());
      b.sales = b.sales.plus(inv.grandTotal.toString()).minus(inv.creditedTotal.toString());
      buckets.set(p, b);

      grossSales = grossSales.plus(inv.grandTotal.toString());
      taxTotal = taxTotal.plus(inv.taxTotal.toString());
      creditedTotal = creditedTotal.plus(inv.creditedTotal.toString());
      outstandingTotal = outstandingTotal.plus(inv.balanceDue.toString());
    }

    let collectedTotal = new Decimal(0);
    for (const pay of payments) {
      const net = new Decimal(pay.amount.toString()).minus(pay.reversedAmount.toString());
      collectedTotal = collectedTotal.plus(net);
      const p = pay.paymentDate.toISOString().slice(0, 7);
      const b = buckets.get(p) ?? {
        period: p,
        count: 0,
        taxable: new Decimal(0),
        tax: new Decimal(0),
        sales: new Decimal(0),
        collected: new Decimal(0),
      };
      b.collected = b.collected.plus(net);
      buckets.set(p, b);
    }

    const pdf = await generateSalesReportPdfBuffer({
      businessName: business?.name || 'Viora Business',
      dateRangeLabel: `${from.toISOString().slice(0, 10)} to ${to.toISOString().slice(0, 10)}`,
      totals: {
        invoiceCount: invoices.length,
        grossSales: grossSales.toFixed(2),
        taxTotal: taxTotal.toFixed(2),
        creditedTotal: creditedTotal.toFixed(2),
        collectedTotal: collectedTotal.toFixed(2),
        outstandingTotal: outstandingTotal.toFixed(2),
      },
      monthlyRows: Array.from(buckets.values())
        .sort((a, b) => a.period.localeCompare(b.period))
        .map((r) => ({
          period: r.period,
          invoiceCount: r.count,
          taxable: r.taxable.toFixed(2),
          tax: r.tax.toFixed(2),
          totalSales: r.sales.toFixed(2),
          collected: r.collected.toFixed(2),
        })),
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'attachment; filename="viora-sales-report.pdf"');
    res.send(pdf);
  } catch (err) {
    next(err);
  }
});
