import { Router } from 'express';
import { Prisma } from '@prisma/client';
import Decimal from 'decimal.js';
import {
  FREE_DAILY_BILL_LIMIT,
  PERMISSIONS,
  calculateInvoiceTotals,
  cancelInvoiceSchema,
  creditNoteCreateSchema,
  derivePaymentMetrics,
  getIndianFinancialYear,
  getStateByCode,
  invoiceUpsertSchema,
  isIntraStateSupply,
} from '@viora/shared';
import { prisma, runSerializableWithRetry } from '../../lib/prisma.js';
import { recordAuditEvent } from '../../lib/audit.js';
import { generateInvoicePdfBuffer, type InvoicePdfInput } from '../../lib/pdf.js';
import { parseOptionalDate, parsePagination } from '../../lib/query.js';
import { deletePrivateFile, readPrivateFile, savePrivateFile } from '../../lib/storage.js';
import { countBillsIssuedToday, resolveEffectivePlan } from '../../lib/subscription.js';
import {
  authenticateSession,
  requireActiveBusiness,
  requirePermission,
  verifyCsrf,
} from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';

export const invoicesRouter = Router();

invoicesRouter.use(authenticateSession, requireActiveBusiness);

function formatInvoiceRow(inv: {
  id: string;
  invoiceNumber: string | null;
  status: 'DRAFT' | 'ISSUED' | 'CANCELLED';
  paymentStatus: 'UNPAID' | 'PARTIAL' | 'PAID' | 'CANCELLED';
  issueDate: Date;
  dueDate: Date;
  grandTotal: Prisma.Decimal;
  creditedTotal: Prisma.Decimal;
  paidTotal: Prisma.Decimal;
  balanceDue: Prisma.Decimal;
  [k: string]: unknown;
}) {
  const derived = derivePaymentMetrics({
    grandTotal: inv.grandTotal.toString(),
    creditedTotal: inv.creditedTotal.toString(),
    paidTotal: inv.paidTotal.toString(),
    status: inv.status,
    dueDate: inv.dueDate,
  });

  return {
    ...inv,
    grandTotal: inv.grandTotal.toFixed(2),
    creditedTotal: inv.creditedTotal.toFixed(2),
    paidTotal: inv.paidTotal.toFixed(2),
    balanceDue: inv.balanceDue.toFixed(2),
    isOverdue: derived.isOverdue,
  };
}

invoicesRouter.get('/', requirePermission(PERMISSIONS.INVOICES_READ), async (req, res, next) => {
  try {
    const businessId = req.auth!.activeBusinessId!;
    const q = String(req.query.q ?? '').trim();
    const status = String(req.query.status ?? '').toUpperCase();
    const paymentStatus = String(req.query.paymentStatus ?? '').toUpperCase();
    const customerId = req.query.customerId ? String(req.query.customerId) : undefined;
    const from = parseOptionalDate(req.query.from, 'from');
    const to = parseOptionalDate(req.query.to, 'to');
    const { page, pageSize } = parsePagination(req.query, 20);

    const nowStart = new Date();
    nowStart.setUTCHours(0, 0, 0, 0);

    const where: Prisma.InvoiceWhereInput = {
      businessId,
      ...(status === 'DRAFT' || status === 'ISSUED' || status === 'CANCELLED'
        ? { status }
        : {}),
      ...(paymentStatus === 'OVERDUE'
        ? {
            status: 'ISSUED',
            balanceDue: { gt: 0 },
            dueDate: { lt: nowStart },
          }
        : paymentStatus === 'UNPAID' || paymentStatus === 'PARTIAL' || paymentStatus === 'PAID'
          ? { paymentStatus }
          : {}),
      ...(customerId ? { customerId } : {}),
      ...(from || to
        ? {
            issueDate: {
              ...(from ? { gte: from } : {}),
              ...(to ? { lte: new Date(to.getTime() + 86399999) } : {}),
            },
          }
        : {}),
      ...(q
        ? {
            OR: [
              { invoiceNumber: { contains: q, mode: 'insensitive' } },
              { customer: { name: { contains: q, mode: 'insensitive' } } },
              { customer: { companyName: { contains: q, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [total, rows] = await Promise.all([
      prisma.invoice.count({ where }),
      prisma.invoice.findMany({
        where,
        include: {
          customer: { select: { id: true, name: true, companyName: true, gstin: true, phone: true } },
        },
        orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    res.json({
      items: rows.map((r) => formatInvoiceRow(r)),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.max(1, Math.ceil(total / pageSize)),
      },
    });
  } catch (err) {
    next(err);
  }
});

invoicesRouter.get('/:id', requirePermission(PERMISSIONS.INVOICES_READ), async (req, res, next) => {
  try {
    const businessId = req.auth!.activeBusinessId!;
    const invoice = await prisma.invoice.findFirst({
      where: { id: String(req.params.id), businessId },
      include: {
        customer: true,
        items: { orderBy: { sortOrder: 'asc' } },
        payments: {
          include: { reversals: true, receipt: true },
          orderBy: { paymentDate: 'desc' },
        },
        creditNotes: {
          include: { items: true },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!invoice) throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice not found');

    const [settings, auditEvents] = await Promise.all([
      prisma.businessSettings.findUnique({ where: { businessId } }),
      prisma.auditEvent.findMany({
        where: { businessId, resourceType: 'Invoice', resourceId: invoice.id },
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
    ]);

    res.json({
      invoice: {
        ...formatInvoiceRow(invoice),
        subtotal: invoice.subtotal.toFixed(2),
        discountTotal: invoice.discountTotal.toFixed(2),
        invoiceDiscountValue: invoice.invoiceDiscountValue.toFixed(2),
        taxableTotal: invoice.taxableTotal.toFixed(2),
        cgstTotal: invoice.cgstTotal.toFixed(2),
        sgstTotal: invoice.sgstTotal.toFixed(2),
        igstTotal: invoice.igstTotal.toFixed(2),
        taxTotal: invoice.taxTotal.toFixed(2),
        roundOff: invoice.roundOff.toFixed(2),
      },
      businessSettings: settings,
      auditEvents,
    });
  } catch (err) {
    next(err);
  }
});

async function buildCalculatedInvoiceData(
  tx: Prisma.TransactionClient,
  businessId: string,
  input: ReturnType<typeof invoiceUpsertSchema.parse>,
) {
  const [business, customer] = await Promise.all([
    tx.business.findUnique({
      where: { id: businessId },
      include: { settings: true },
    }),
    tx.customer.findFirst({
      where: { id: input.customerId, businessId },
    }),
  ]);

  if (!business || !business.settings) {
    throw new AppError(400, 'SETTINGS_MISSING', 'Business settings must be configured');
  }
  if (!customer) {
    throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Selected customer does not exist');
  }
  if (customer.isArchived) {
    throw new AppError(400, 'CUSTOMER_ARCHIVED', 'Archived customers cannot be used for new invoices');
  }

  const issueDate = new Date(input.issueDate);
  const dueDate = new Date(input.dueDate);
  if (Number.isNaN(issueDate.getTime()) || Number.isNaN(dueDate.getTime())) {
    throw new AppError(400, 'INVALID_DATE', 'Issue date and due date must be valid dates');
  }
  if (dueDate < issueDate) {
    throw new AppError(400, 'INVALID_DUE_DATE', 'Due date cannot be earlier than issue date');
  }

  const posState = getStateByCode(input.placeOfSupplyCode);
  if (!posState) {
    throw new AppError(400, 'INVALID_POS', 'Select a valid Place of Supply state code');
  }

  const isGstInvoice = business.settings.gstEnabled ? input.isGstInvoice : false;
  const isIntraState = isIntraStateSupply(business.settings.stateCode, posState.code);

  let totals;
  try {
    totals = calculateInvoiceTotals({
      items: input.items,
      isGstInvoice,
      isIntraState,
      taxMode: input.taxMode,
      invoiceDiscountType: input.invoiceDiscountType,
      invoiceDiscountValue: input.invoiceDiscountValue,
      roundOffEnabled: input.roundOffEnabled,
    });
  } catch (err) {
    throw new AppError(
      400,
      'CALCULATION_ERROR',
      err instanceof Error ? err.message : 'Invalid invoice calculation inputs',
    );
  }

  const fyRule =
    business.settings.financialYearRule === 'CALENDAR' ? 'CALENDAR' : 'APRIL_MARCH';
  const financialYear = getIndianFinancialYear(issueDate, fyRule);
  const series = input.series || business.settings.invoicePrefix || 'INV';

  return {
    business,
    settings: business.settings,
    customer,
    issueDate,
    dueDate,
    posState,
    isGstInvoice,
    financialYear,
    series,
    totals,
  };
}

// Create Draft Invoice
invoicesRouter.post(
  '/',
  verifyCsrf,
  requirePermission(PERMISSIONS.INVOICES_WRITE),
  async (req, res, next) => {
    try {
      const input = invoiceUpsertSchema.parse(req.body);
      const businessId = req.auth!.activeBusinessId!;

      const created = await prisma.$transaction(async (tx) => {
        const calc = await buildCalculatedInvoiceData(tx, businessId, input);

        const invoice = await tx.invoice.create({
          data: {
            businessId,
            customerId: calc.customer.id,
            createdById: req.auth!.userId,
            series: calc.series,
            financialYear: calc.financialYear,
            status: 'DRAFT',
            paymentStatus: 'UNPAID',
            issueDate: calc.issueDate,
            dueDate: calc.dueDate,
            placeOfSupplyCode: calc.posState.code,
            placeOfSupplyName: calc.posState.name,
            isGstInvoice: calc.isGstInvoice,
            taxMode: input.taxMode,
            subtotal: calc.totals.subtotal,
            discountTotal: calc.totals.discountTotal,
            invoiceDiscountType: calc.totals.invoiceDiscountType,
            invoiceDiscountValue: calc.totals.invoiceDiscountValue,
            taxableTotal: calc.totals.taxableTotal,
            cgstTotal: calc.totals.cgstTotal,
            sgstTotal: calc.totals.sgstTotal,
            igstTotal: calc.totals.igstTotal,
            taxTotal: calc.totals.taxTotal,
            roundOff: calc.totals.roundOff,
            grandTotal: calc.totals.grandTotal,
            creditedTotal: '0.00',
            paidTotal: '0.00',
            balanceDue: calc.totals.grandTotal,
            notes: input.notes ?? calc.settings.defaultNotes ?? null,
            terms: input.terms ?? calc.settings.defaultTerms ?? null,
            items: {
              create: calc.totals.items.map((item, idx) => ({
                sortOrder: idx,
                productId: item.productId,
                itemName: item.itemName,
                itemDescription: item.itemDescription,
                sku: item.sku,
                hsnSac: item.hsnSac,
                unit: item.unit,
                quantity: item.quantity,
                unitPrice: item.unitPrice,
                discountType: item.discountType,
                discountValue: item.discountValue,
                discountAmount: item.discountAmount,
                taxRate: item.taxRate,
                taxableAmount: item.taxableAmount,
                cgstRate: item.cgstRate,
                cgstAmount: item.cgstAmount,
                sgstRate: item.sgstRate,
                sgstAmount: item.sgstAmount,
                igstRate: item.igstRate,
                igstAmount: item.igstAmount,
                taxAmount: item.taxAmount,
                lineTotal: item.lineTotal,
              })),
            },
          },
          include: { items: true, customer: true },
        });

        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          businessId,
          action: 'INVOICE_DRAFT_CREATED',
          resourceType: 'Invoice',
          resourceId: invoice.id,
          ipAddress: req.clientIp,
          requestId: req.requestId,
        });

        return invoice;
      });

      res.status(201).json({ invoice: formatInvoiceRow(created) });
    } catch (err) {
      next(err);
    }
  },
);

// Update Draft Invoice
invoicesRouter.put(
  '/:id',
  verifyCsrf,
  requirePermission(PERMISSIONS.INVOICES_WRITE),
  async (req, res, next) => {
    try {
      const input = invoiceUpsertSchema.parse(req.body);
      const businessId = req.auth!.activeBusinessId!;
      const invoiceId = String(req.params.id);

      const updated = await prisma.$transaction(async (tx) => {
        const existing = await tx.invoice.findFirst({
          where: { id: invoiceId, businessId },
        });
        if (!existing) throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice not found');
        if (existing.status !== 'DRAFT') {
          throw new AppError(
            409,
            'INVOICE_IMMUTABLE',
            'Issued or cancelled invoices cannot be edited directly. Use Credit Note or Cancellation.',
          );
        }

        const calc = await buildCalculatedInvoiceData(tx, businessId, input);

        await tx.invoiceItem.deleteMany({ where: { invoiceId: existing.id } });

        const saved = await tx.invoice.update({
          where: { id: existing.id },
          data: {
            customerId: calc.customer.id,
            series: calc.series,
            financialYear: calc.financialYear,
            issueDate: calc.issueDate,
            dueDate: calc.dueDate,
            placeOfSupplyCode: calc.posState.code,
            placeOfSupplyName: calc.posState.name,
            isGstInvoice: calc.isGstInvoice,
            taxMode: input.taxMode,
            subtotal: calc.totals.subtotal,
            discountTotal: calc.totals.discountTotal,
            invoiceDiscountType: calc.totals.invoiceDiscountType,
            invoiceDiscountValue: calc.totals.invoiceDiscountValue,
            taxableTotal: calc.totals.taxableTotal,
            cgstTotal: calc.totals.cgstTotal,
            sgstTotal: calc.totals.sgstTotal,
            igstTotal: calc.totals.igstTotal,
            taxTotal: calc.totals.taxTotal,
            roundOff: calc.totals.roundOff,
            grandTotal: calc.totals.grandTotal,
            balanceDue: calc.totals.grandTotal,
            notes: input.notes ?? null,
            terms: input.terms ?? null,
            items: {
              create: calc.totals.items.map((item, idx) => ({
                sortOrder: idx,
                productId: item.productId,
                itemName: item.itemName,
                itemDescription: item.itemDescription,
                sku: item.sku,
                hsnSac: item.hsnSac,
                unit: item.unit,
                quantity: item.quantity,
                unitPrice: item.unitPrice,
                discountType: item.discountType,
                discountValue: item.discountValue,
                discountAmount: item.discountAmount,
                taxRate: item.taxRate,
                taxableAmount: item.taxableAmount,
                cgstRate: item.cgstRate,
                cgstAmount: item.cgstAmount,
                sgstRate: item.sgstRate,
                sgstAmount: item.sgstAmount,
                igstRate: item.igstRate,
                igstAmount: item.igstAmount,
                taxAmount: item.taxAmount,
                lineTotal: item.lineTotal,
              })),
            },
          },
          include: { items: true, customer: true },
        });

        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          businessId,
          action: 'INVOICE_DRAFT_UPDATED',
          resourceType: 'Invoice',
          resourceId: saved.id,
          ipAddress: req.clientIp,
          requestId: req.requestId,
        });

        return saved;
      });

      res.json({ invoice: formatInvoiceRow(updated) });
    } catch (err) {
      next(err);
    }
  },
);

// Delete Draft Only
invoicesRouter.delete(
  '/:id',
  verifyCsrf,
  requirePermission(PERMISSIONS.INVOICES_WRITE),
  async (req, res, next) => {
    try {
      const businessId = req.auth!.activeBusinessId!;
      const existing = await prisma.invoice.findFirst({
        where: { id: String(req.params.id), businessId },
      });
      if (!existing) throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice not found');
      if (existing.status !== 'DRAFT') {
        throw new AppError(
          409,
          'CANNOT_DELETE_ISSUED',
          'Issued or cancelled invoices cannot be deleted. Use cancellation or credit notes.',
        );
      }

      await prisma.invoice.delete({ where: { id: existing.id } });
      await recordAuditEvent(prisma, {
        actorUserId: req.auth!.userId,
        actorEmail: req.auth!.email,
        actorRole: req.auth!.platformRole,
        businessId,
        action: 'INVOICE_DRAFT_DELETED',
        resourceType: 'Invoice',
        resourceId: existing.id,
        ipAddress: req.clientIp,
        requestId: req.requestId,
      });

      res.json({ message: 'Draft deleted' });
    } catch (err) {
      next(err);
    }
  },
);

// Issue Draft Invoice (Serializable + Idempotent + Unique Numbering + Snapshots)
invoicesRouter.post(
  '/:id/issue',
  verifyCsrf,
  requirePermission(PERMISSIONS.INVOICES_ISSUE),
  async (req, res, next) => {
    try {
      const businessId = req.auth!.activeBusinessId!;
      const invoiceId = String(req.params.id);
      const idempotencyKey =
        req.header('idempotency-key') ||
        (typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined);

      const issued = await runSerializableWithRetry(async (tx) => {
        if (idempotencyKey) {
          const existingIdem = await tx.invoice.findFirst({
            where: { businessId, idempotencyKey },
            include: { items: true, customer: true },
          });
          if (existingIdem) return existingIdem;
        }

        const draft = await tx.invoice.findFirst({
          where: { id: invoiceId, businessId },
          include: {
            items: { orderBy: { sortOrder: 'asc' } },
            customer: true,
            business: { include: { settings: true } },
          },
        });

        if (!draft) throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice not found');
        if (draft.status === 'ISSUED') {
          return draft;
        }
        if (draft.status === 'CANCELLED') {
          throw new AppError(409, 'ALREADY_CANCELLED', 'Cancelled invoice cannot be issued');
        }
        if (draft.customer.isArchived) {
          throw new AppError(
            400,
            'CUSTOMER_ARCHIVED',
            'Cannot issue invoice for an archived customer',
          );
        }
        if (draft.items.length === 0) {
          throw new AppError(400, 'EMPTY_ITEMS', 'Invoice must contain at least one item');
        }

        const effectivePlan = resolveEffectivePlan(draft.business);
        if (effectivePlan === 'FREE') {
          const issuedToday = await countBillsIssuedToday(tx, businessId);
          if (issuedToday >= FREE_DAILY_BILL_LIMIT) {
            throw new AppError(
              403,
              'DAILY_BILL_LIMIT_REACHED',
              `Free plan allows up to ${FREE_DAILY_BILL_LIMIT} bills per day. Upgrade to a paid plan for unlimited billing.`,
            );
          }
        }

        const settings = draft.business.settings!;
        const seq = await tx.invoiceSequence.upsert({
          where: {
            businessId_financialYear_series: {
              businessId,
              financialYear: draft.financialYear,
              series: draft.series,
            },
          },
          create: {
            businessId,
            financialYear: draft.financialYear,
            series: draft.series,
            nextNumber: 2,
          },
          update: {
            nextNumber: { increment: 1 },
          },
        });

        const allocatedSeqNum = seq.nextNumber - 1;
        const invoiceNumber = `${draft.series}/${draft.financialYear}/${String(allocatedSeqNum).padStart(4, '0')}`;

        // Server-side recalculation lock at issue time
        const isIntraState = isIntraStateSupply(settings.stateCode, draft.placeOfSupplyCode);
        const totals = calculateInvoiceTotals({
          items: draft.items.map((item) => ({
            productId: item.productId,
            itemName: item.itemName,
            itemDescription: item.itemDescription,
            sku: item.sku,
            hsnSac: item.hsnSac,
            unit: item.unit,
            quantity: item.quantity.toString(),
            unitPrice: item.unitPrice.toString(),
            discountType: item.discountType,
            discountValue: item.discountValue.toString(),
            taxRate: item.taxRate.toString(),
          })),
          isGstInvoice: draft.isGstInvoice,
          isIntraState,
          taxMode: draft.taxMode,
          invoiceDiscountType: draft.invoiceDiscountType,
          invoiceDiscountValue: draft.invoiceDiscountValue.toString(),
          roundOffEnabled: Number(draft.roundOff) !== 0 || settings.roundOffEnabled,
        });

        // Optional inventory stock deduction with non-negative stock check
        for (const item of draft.items) {
          if (item.productId) {
            const prod = await tx.product.findFirst({
              where: { id: item.productId, businessId },
            });
            if (prod && prod.trackStock) {
              if (new Decimal(prod.stockQuantity.toString()).lt(item.quantity.toString())) {
                throw new AppError(
                  409,
                  'INSUFFICIENT_STOCK',
                  `Insufficient stock for "${prod.name}" (available: ${prod.stockQuantity.toString()}, requested: ${item.quantity.toString()})`,
                );
              }
              await tx.product.update({
                where: { id: prod.id },
                data: { stockQuantity: { decrement: item.quantity } },
              });
            }
          }
        }

        // Sync recalculated item tax splits in case business state changed after draft creation
        for (let i = 0; i < draft.items.length; i++) {
          const origItem = draft.items[i];
          const calcItem = totals.items[i];
          if (origItem && calcItem) {
            await tx.invoiceItem.update({
              where: { id: origItem.id },
              data: {
                taxableAmount: calcItem.taxableAmount,
                cgstRate: calcItem.cgstRate,
                cgstAmount: calcItem.cgstAmount,
                sgstRate: calcItem.sgstRate,
                sgstAmount: calcItem.sgstAmount,
                igstRate: calcItem.igstRate,
                igstAmount: calcItem.igstAmount,
                taxAmount: calcItem.taxAmount,
                lineTotal: calcItem.lineTotal,
              },
            });
          }
        }

        const businessSnapshot = {
          name: draft.business.name,
          legalName: draft.business.legalName,
          gstin: settings.gstin,
          pan: settings.pan,
          phone: settings.phone,
          email: settings.email,
          addressLine1: settings.addressLine1,
          addressLine2: settings.addressLine2,
          city: settings.city,
          state: settings.state,
          stateCode: settings.stateCode,
          pincode: settings.pincode,
          logoPath: settings.logoPath,
          bankName: settings.bankName,
          bankAccountNumber: settings.bankAccountNumber,
          bankIfsc: settings.bankIfsc,
          bankBranch: settings.bankBranch,
          upiId: settings.upiId,
          invoiceTemplate: settings.invoiceTemplate,
        };

        const customerSnapshot = {
          name: draft.customer.name,
          companyName: draft.customer.companyName,
          phone: draft.customer.phone,
          email: draft.customer.email,
          gstin: draft.customer.gstin,
          state: draft.customer.state,
          stateCode: draft.customer.stateCode,
          billingAddress: draft.customer.billingAddress,
          shippingAddress: draft.customer.shippingAddress,
        };

        const updatedInvoice = await tx.invoice.update({
          where: { id: draft.id },
          data: {
            invoiceNumber,
            status: 'ISSUED',
            paymentStatus: Number(totals.grandTotal) === 0 ? 'PAID' : 'UNPAID',
            subtotal: totals.subtotal,
            discountTotal: totals.discountTotal,
            taxableTotal: totals.taxableTotal,
            cgstTotal: totals.cgstTotal,
            sgstTotal: totals.sgstTotal,
            igstTotal: totals.igstTotal,
            taxTotal: totals.taxTotal,
            roundOff: totals.roundOff,
            grandTotal: totals.grandTotal,
            balanceDue: totals.grandTotal,
            businessSnapshotJson: businessSnapshot as Prisma.InputJsonValue,
            customerSnapshotJson: customerSnapshot as Prisma.InputJsonValue,
            idempotencyKey: idempotencyKey ?? null,
            issuedAt: new Date(),
          },
          include: { items: { orderBy: { sortOrder: 'asc' } }, customer: true },
        });

        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          businessId,
          action: 'INVOICE_ISSUED',
          resourceType: 'Invoice',
          resourceId: updatedInvoice.id,
          ipAddress: req.clientIp,
          requestId: req.requestId,
          metadata: { invoiceNumber, grandTotal: totals.grandTotal },
        });

        return updatedInvoice;
      });

      res.json({ invoice: formatInvoiceRow(issued) });
    } catch (err) {
      next(err);
    }
  },
);

// Cancel Issued Invoice
invoicesRouter.post(
  '/:id/cancel',
  verifyCsrf,
  requirePermission(PERMISSIONS.INVOICES_CORRECT),
  async (req, res, next) => {
    try {
      const input = cancelInvoiceSchema.parse(req.body);
      const businessId = req.auth!.activeBusinessId!;
      const invoiceId = String(req.params.id);

      const cancelled = await prisma.$transaction(async (tx) => {
        const inv = await tx.invoice.findFirst({
          where: { id: invoiceId, businessId },
          include: { items: true },
        });
        if (!inv) throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice not found');
        if (inv.status !== 'ISSUED') {
          throw new AppError(409, 'INVALID_STATUS', 'Only issued invoices can be cancelled');
        }
        if (Number(inv.paidTotal) > 0) {
          throw new AppError(
            409,
            'PAYMENTS_EXIST',
            'Reverse recorded payments before cancelling this invoice, or issue a Credit Note.',
          );
        }
        if (Number(inv.creditedTotal) > 0) {
          throw new AppError(
            409,
            'CREDIT_NOTES_EXIST',
            'Invoices with issued credit notes cannot be cancelled.',
          );
        }

        for (const item of inv.items) {
          if (item.productId) {
            const prod = await tx.product.findFirst({ where: { id: item.productId, businessId } });
            if (prod && prod.trackStock) {
              await tx.product.update({
                where: { id: prod.id },
                data: { stockQuantity: { increment: item.quantity } },
              });
            }
          }
        }

        const oldPdfPath = inv.pdfPath;
        const updated = await tx.invoice.update({
          where: { id: inv.id },
          data: {
            status: 'CANCELLED',
            paymentStatus: 'CANCELLED',
            balanceDue: '0.00',
            cancellationReason: input.reason,
            cancelledAt: new Date(),
            pdfPath: null,
            pdfRevision: { increment: 1 },
          },
        });

        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          businessId,
          action: 'INVOICE_CANCELLED',
          resourceType: 'Invoice',
          resourceId: inv.id,
          ipAddress: req.clientIp,
          requestId: req.requestId,
          metadata: { reason: input.reason },
        });

        return { updated, oldPdfPath };
      });

      if (cancelled.oldPdfPath) {
        await deletePrivateFile(cancelled.oldPdfPath).catch(() => {});
      }

      res.json({ invoice: formatInvoiceRow(cancelled.updated) });
    } catch (err) {
      next(err);
    }
  },
);

// Issue Credit Note against Issued Invoice
invoicesRouter.post(
  '/:id/credit-note',
  verifyCsrf,
  requirePermission(PERMISSIONS.INVOICES_CORRECT),
  async (req, res, next) => {
    try {
      const input = creditNoteCreateSchema.parse(req.body);
      const businessId = req.auth!.activeBusinessId!;
      const invoiceId = String(req.params.id);
      const idempotencyKey =
        req.header('idempotency-key') || input.idempotencyKey || undefined;

      const result = await runSerializableWithRetry(async (tx) => {
        if (idempotencyKey) {
          const existingCn = await tx.creditNote.findFirst({
            where: { businessId, idempotencyKey },
            include: { items: true },
          });
          if (existingCn) return { cn: existingCn, oldPdfPath: null };
        }

        const inv = await tx.invoice.findFirst({
          where: { id: invoiceId, businessId },
          include: { business: { include: { settings: true } } },
        });
        if (!inv) throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice not found');
        if (inv.status !== 'ISSUED') {
          throw new AppError(409, 'INVALID_STATUS', 'Credit notes can only be issued on issued invoices');
        }

        const settings = inv.business.settings!;
        const isIntraState = isIntraStateSupply(settings.stateCode, inv.placeOfSupplyCode);
        const calc = calculateInvoiceTotals({
          items: input.items.map((it) => ({
            itemName: it.itemName,
            hsnSac: it.hsnSac,
            quantity: it.quantity,
            unitPrice: it.unitPrice,
            taxRate: it.taxRate,
          })),
          isGstInvoice: inv.isGstInvoice,
          isIntraState,
          taxMode: 'TAX_EXCLUSIVE',
        });

        const creditTotal = new Decimal(calc.grandTotal);
        const maxCreditable = new Decimal(inv.grandTotal.toString()).minus(
          inv.creditedTotal.toString(),
        );
        if (creditTotal.gt(maxCreditable)) {
          throw new AppError(
            400,
            'CREDIT_EXCEEDS_INVOICE',
            `Credit note total (${creditTotal.toFixed(2)}) exceeds remaining creditable amount (${maxCreditable.toFixed(2)})`,
          );
        }

        const cnPrefix = settings.creditNotePrefix || 'CN';
        const seq = await tx.invoiceSequence.upsert({
          where: {
            businessId_financialYear_series: {
              businessId,
              financialYear: inv.financialYear,
              series: cnPrefix,
            },
          },
          create: {
            businessId,
            financialYear: inv.financialYear,
            series: cnPrefix,
            nextNumber: 2,
          },
          update: { nextNumber: { increment: 1 } },
        });

        const cnNumber = `${cnPrefix}/${inv.financialYear}/${String(seq.nextNumber - 1).padStart(4, '0')}`;

        const cnIssueDate = input.issueDate ? parseOptionalDate(input.issueDate, 'issueDate')! : new Date();
        if (cnIssueDate.getTime() < inv.issueDate.getTime()) {
          throw new AppError(
            400,
            'INVALID_CREDIT_NOTE_DATE',
            'Credit note issue date cannot be earlier than the invoice issue date',
          );
        }

        const cn = await tx.creditNote.create({
          data: {
            businessId,
            invoiceId: inv.id,
            creditNoteNumber: cnNumber,
            financialYear: inv.financialYear,
            reason: input.reason,
            issueDate: cnIssueDate,
            subtotal: calc.taxableTotal,
            cgstTotal: calc.cgstTotal,
            sgstTotal: calc.sgstTotal,
            igstTotal: calc.igstTotal,
            taxTotal: calc.taxTotal,
            grandTotal: calc.grandTotal,
            createdById: req.auth!.userId,
            idempotencyKey: idempotencyKey ?? null,
            items: {
              create: calc.items.map((it) => ({
                itemName: it.itemName,
                hsnSac: it.hsnSac,
                quantity: it.quantity,
                unitPrice: it.unitPrice,
                taxRate: it.taxRate,
                taxableAmount: it.taxableAmount,
                cgstAmount: it.cgstAmount,
                sgstAmount: it.sgstAmount,
                igstAmount: it.igstAmount,
                taxAmount: it.taxAmount,
                lineTotal: it.lineTotal,
              })),
            },
          },
          include: { items: true },
        });

        const newCreditedTotal = new Decimal(inv.creditedTotal.toString()).plus(creditTotal);
        const metrics = derivePaymentMetrics({
          grandTotal: inv.grandTotal.toString(),
          creditedTotal: newCreditedTotal,
          paidTotal: inv.paidTotal.toString(),
          status: inv.status,
          dueDate: inv.dueDate,
        });

        const oldPdfPath = inv.pdfPath;
        await tx.invoice.update({
          where: { id: inv.id },
          data: {
            creditedTotal: newCreditedTotal.toFixed(2),
            balanceDue: metrics.balanceDue,
            paymentStatus: metrics.paymentStatus,
            pdfPath: null,
            pdfRevision: { increment: 1 },
          },
        });

        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          businessId,
          action: 'CREDIT_NOTE_ISSUED',
          resourceType: 'Invoice',
          resourceId: inv.id,
          ipAddress: req.clientIp,
          requestId: req.requestId,
          metadata: { creditNoteNumber: cnNumber, amount: calc.grandTotal, reason: input.reason },
        });

        return { cn, oldPdfPath };
      });

      if (result.oldPdfPath) {
        await deletePrivateFile(result.oldPdfPath).catch(() => {});
      }

      res.status(201).json({ creditNote: result.cn });
    } catch (err) {
      next(err);
    }
  },
);

export async function renderOrGetInvoicePdfBuffer(
  invoiceId: string,
  businessId: string,
  templateOverride?: string,
  hooks?: { onBeforeCache?: () => Promise<void> },
) {
  const invoice = await prisma.invoice.findFirst({
    where: { id: invoiceId, businessId },
    include: {
      items: { orderBy: { sortOrder: 'asc' } },
      customer: true,
      business: { include: { settings: true } },
    },
  });
  if (!invoice) throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice not found');

  const settings = invoice.business.settings!;
  const bizSnap =
    (invoice.businessSnapshotJson as InvoicePdfInput['businessSnapshot'] | null) ?? {
      name: invoice.business.name,
      legalName: invoice.business.legalName,
      gstin: settings.gstin,
      pan: settings.pan,
      phone: settings.phone,
      email: settings.email,
      addressLine1: settings.addressLine1,
      addressLine2: settings.addressLine2,
      city: settings.city,
      state: settings.state,
      stateCode: settings.stateCode,
      pincode: settings.pincode,
      logoPath: settings.logoPath,
      bankName: settings.bankName,
      bankAccountNumber: settings.bankAccountNumber,
      bankIfsc: settings.bankIfsc,
      bankBranch: settings.bankBranch,
      upiId: settings.upiId,
    };

  const custSnap =
    (invoice.customerSnapshotJson as InvoicePdfInput['customerSnapshot'] | null) ?? {
      name: invoice.customer.name,
      companyName: invoice.customer.companyName,
      phone: invoice.customer.phone,
      email: invoice.customer.email,
      gstin: invoice.customer.gstin,
      state: invoice.customer.state,
      stateCode: invoice.customer.stateCode,
      billingAddress: invoice.customer.billingAddress,
      shippingAddress: invoice.customer.shippingAddress,
    };

  const templateParam = String(templateOverride || '').toUpperCase();
  const template: 'CLASSIC' | 'MODERN' | 'COMPACT' =
    templateParam === 'MODERN' || templateParam === 'COMPACT' || templateParam === 'CLASSIC'
      ? templateParam
      : settings.invoiceTemplate;

  const expectedRevision = invoice.pdfRevision;
  const canUseCached = invoice.status === 'ISSUED' && invoice.pdfPath && !templateParam;

  let pdfBuffer: Buffer;
  if (canUseCached && invoice.pdfPath) {
    try {
      pdfBuffer = await readPrivateFile(invoice.pdfPath);
    } catch {
      pdfBuffer = await generateAndCache();
    }
  } else {
    pdfBuffer = await generateAndCache();
  }

  async function generateAndCache() {
    const buf = await generateInvoicePdfBuffer({
      invoiceNumber: invoice!.invoiceNumber || `DRAFT-${invoice!.id.slice(0, 6).toUpperCase()}`,
      status: invoice!.status,
      paymentStatus: invoice!.paymentStatus,
      issueDate: invoice!.issueDate,
      dueDate: invoice!.dueDate,
      placeOfSupplyCode: invoice!.placeOfSupplyCode,
      placeOfSupplyName: invoice!.placeOfSupplyName,
      isGstInvoice: invoice!.isGstInvoice,
      taxMode: invoice!.taxMode,
      template,
      subtotal: invoice!.subtotal.toFixed(2),
      discountTotal: invoice!.discountTotal.toFixed(2),
      taxableTotal: invoice!.taxableTotal.toFixed(2),
      cgstTotal: invoice!.cgstTotal.toFixed(2),
      sgstTotal: invoice!.sgstTotal.toFixed(2),
      igstTotal: invoice!.igstTotal.toFixed(2),
      taxTotal: invoice!.taxTotal.toFixed(2),
      roundOff: invoice!.roundOff.toFixed(2),
      grandTotal: invoice!.grandTotal.toFixed(2),
      creditedTotal: invoice!.creditedTotal.toFixed(2),
      paidTotal: invoice!.paidTotal.toFixed(2),
      balanceDue: invoice!.balanceDue.toFixed(2),
      notes: invoice!.notes,
      terms: invoice!.terms,
      businessSnapshot: bizSnap,
      customerSnapshot: custSnap,
      items: invoice!.items.map((it) => ({
        itemName: it.itemName,
        itemDescription: it.itemDescription,
        hsnSac: it.hsnSac,
        unit: it.unit,
        quantity: it.quantity.toString(),
        unitPrice: it.unitPrice.toFixed(2),
        discountAmount: it.discountAmount.toFixed(2),
        taxRate: it.taxRate.toFixed(2),
        taxableAmount: it.taxableAmount.toFixed(2),
        cgstAmount: it.cgstAmount.toFixed(2),
        sgstAmount: it.sgstAmount.toFixed(2),
        igstAmount: it.igstAmount.toFixed(2),
        taxAmount: it.taxAmount.toFixed(2),
        lineTotal: it.lineTotal.toFixed(2),
      })),
    });

    if (invoice!.status === 'ISSUED' && !templateParam) {
      if (hooks?.onBeforeCache) {
        await hooks.onBeforeCache();
      }
      const key = await savePrivateFile('pdfs', '.pdf', buf);
      const cached = await prisma.invoice.updateMany({
        where: {
          id: invoice!.id,
          status: 'ISSUED',
          pdfRevision: expectedRevision,
        },
        data: { pdfPath: key },
      });
      if (cached.count === 0) {
        // Concurrent payment, reversal, credit note, or cancellation bumped pdfRevision; discard stale PDF.
        await deletePrivateFile(key).catch(() => {});
      }
    }
    return buf;
  }

  return { invoice, pdfBuffer };
}

// Preview / Download Invoice PDF
invoicesRouter.get('/:id/pdf', requirePermission(PERMISSIONS.INVOICES_READ), async (req, res, next) => {
  try {
    const businessId = req.auth!.activeBusinessId!;
    const { invoice, pdfBuffer } = await renderOrGetInvoicePdfBuffer(
      String(req.params.id),
      businessId,
      req.query.template ? String(req.query.template) : undefined,
    );

    const safeFileNum = (invoice.invoiceNumber || 'draft').replace(/[^a-zA-Z0-9-_]/g, '_');
    const disposition = req.query.download === '1' ? 'attachment' : 'inline';
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${disposition}; filename="${safeFileNum}.pdf"`);
    res.send(pdfBuffer);
  } catch (err) {
    next(err);
  }
});
