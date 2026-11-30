import { Router } from 'express';
import { Prisma } from '@prisma/client';
import Decimal from 'decimal.js';
import {
  PERMISSIONS,
  derivePaymentMetrics,
  getIndianFinancialYear,
  recordPaymentSchema,
  reversePaymentSchema,
} from '@viora/shared';
import { prisma, runSerializableWithRetry } from '../../lib/prisma.js';
import { recordAuditEvent } from '../../lib/audit.js';
import { generateReceiptPdfBuffer } from '../../lib/pdf.js';
import { enqueueOutboxJob, processPendingOutboxJobs } from '../../lib/outbox.js';
import { parseOptionalDate, parsePagination } from '../../lib/query.js';
import { deletePrivateFile } from '../../lib/storage.js';
import {
  authenticateSession,
  requireActiveBusiness,
  requirePermission,
  verifyCsrf,
} from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';

export const paymentsRouter = Router();

paymentsRouter.use(authenticateSession, requireActiveBusiness);

paymentsRouter.get('/', requirePermission(PERMISSIONS.PAYMENTS_READ), async (req, res, next) => {
  try {
    const businessId = req.auth!.activeBusinessId!;
    const method = String(req.query.method ?? '').toUpperCase();
    const q = String(req.query.q ?? '').trim();
    const from = parseOptionalDate(req.query.from, 'from');
    const to = parseOptionalDate(req.query.to, 'to');
    const { page, pageSize } = parsePagination(req.query, 25);

    const where: Prisma.PaymentWhereInput = {
      businessId,
      ...(method && ['CASH', 'UPI', 'BANK_TRANSFER', 'CARD', 'OTHER'].includes(method)
        ? { method: method as 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CARD' | 'OTHER' }
        : {}),
      ...(from || to
        ? {
            paymentDate: {
              ...(from ? { gte: from } : {}),
              ...(to ? { lte: new Date(to.getTime() + 86399999) } : {}),
            },
          }
        : {}),
      ...(q
        ? {
            OR: [
              { referenceNumber: { contains: q, mode: 'insensitive' } },
              { invoice: { invoiceNumber: { contains: q, mode: 'insensitive' } } },
              { invoice: { customer: { name: { contains: q, mode: 'insensitive' } } } },
            ],
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      prisma.payment.count({ where }),
      prisma.payment.findMany({
        where,
        include: {
          invoice: {
            select: {
              id: true,
              invoiceNumber: true,
              grandTotal: true,
              balanceDue: true,
              customer: { select: { id: true, name: true, companyName: true } },
            },
          },
          receipt: { select: { id: true, receiptNumber: true, issuedAt: true } },
          reversals: true,
        },
        orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    res.json({
      items: items.map((p) => ({
        ...p,
        amount: p.amount.toFixed(2),
        reversedAmount: p.reversedAmount.toFixed(2),
        netAmount: new Decimal(p.amount.toString())
          .minus(p.reversedAmount.toString())
          .toFixed(2),
      })),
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

// Record Payment (Serializable + Idempotent + Auto Receipt)
paymentsRouter.post(
  '/',
  verifyCsrf,
  requirePermission(PERMISSIONS.PAYMENTS_RECORD),
  async (req, res, next) => {
    try {
      const input = recordPaymentSchema.parse(req.body);
      const businessId = req.auth!.activeBusinessId!;
      const idempotencyKey =
        req.header('idempotency-key') || input.idempotencyKey || undefined;

      const result = await runSerializableWithRetry(async (tx) => {
          if (idempotencyKey) {
            const existing = await tx.payment.findFirst({
              where: { businessId, idempotencyKey },
              include: { receipt: true, invoice: true },
            });
            if (existing) {
              return { payment: existing, duplicate: true };
            }
          }

          const invoice = await tx.invoice.findFirst({
            where: { id: input.invoiceId, businessId },
            include: {
              customer: true,
              business: { include: { settings: true } },
            },
          });
          if (!invoice) throw new AppError(404, 'INVOICE_NOT_FOUND', 'Invoice not found');
          if (invoice.status !== 'ISSUED') {
            throw new AppError(
              400,
              'INVOICE_NOT_ISSUED',
              'Payments can only be recorded against issued invoices',
            );
          }

          const payAmount = new Decimal(input.amount).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
          const currentBalance = new Decimal(invoice.balanceDue.toString());

          if (payAmount.lte(0)) {
            throw new AppError(400, 'INVALID_AMOUNT', 'Payment amount must be greater than zero');
          }
          if (payAmount.gt(currentBalance)) {
            throw new AppError(
              400,
              'OVERPAYMENT_NOT_ALLOWED',
              `Payment (${payAmount.toFixed(2)}) exceeds outstanding invoice balance (${currentBalance.toFixed(2)})`,
            );
          }

          const payDate = new Date(input.paymentDate);
          if (Number.isNaN(payDate.getTime())) {
            throw new AppError(400, 'INVALID_DATE', 'Invalid payment date');
          }

          const payment = await tx.payment.create({
            data: {
              businessId,
              invoiceId: invoice.id,
              recordedById: req.auth!.userId,
              amount: payAmount.toFixed(2),
              paymentDate: payDate,
              method: input.method,
              referenceNumber: input.referenceNumber || null,
              notes: input.notes || null,
              idempotencyKey: idempotencyKey ?? null,
            },
          });

          const newPaidTotal = new Decimal(invoice.paidTotal.toString()).plus(payAmount);
          const metrics = derivePaymentMetrics({
            grandTotal: invoice.grandTotal.toString(),
            creditedTotal: invoice.creditedTotal.toString(),
            paidTotal: newPaidTotal,
            status: invoice.status,
            dueDate: invoice.dueDate,
          });

          const oldPdfPath = invoice.pdfPath;
          const updatedInvoice = await tx.invoice.update({
            where: { id: invoice.id },
            data: {
              paidTotal: newPaidTotal.toFixed(2),
              balanceDue: metrics.balanceDue,
              paymentStatus: metrics.paymentStatus,
              pdfPath: null,
              pdfRevision: { increment: 1 },
            },
          });

          const settings = invoice.business.settings;
          if (!settings) {
            throw new AppError(400, 'SETTINGS_MISSING', 'Business settings must be configured');
          }
          const fy = getIndianFinancialYear(
            payDate,
            settings.financialYearRule === 'CALENDAR' ? 'CALENDAR' : 'APRIL_MARCH',
          );
          const rcpPrefix = settings.receiptPrefix || 'RCP';
          const seq = await tx.invoiceSequence.upsert({
            where: {
              businessId_financialYear_series: {
                businessId,
                financialYear: fy,
                series: rcpPrefix,
              },
            },
            create: { businessId, financialYear: fy, series: rcpPrefix, nextNumber: 2 },
            update: { nextNumber: { increment: 1 } },
          });
          const receiptNumber = `${rcpPrefix}/${fy}/${String(seq.nextNumber - 1).padStart(4, '0')}`;

          const receipt = await tx.receipt.create({
            data: {
              businessId,
              paymentId: payment.id,
              receiptNumber,
              snapshotJson: {
                businessName: invoice.business.name,
                customerName: invoice.customer.companyName || invoice.customer.name,
                invoiceNumber: invoice.invoiceNumber,
                amount: payAmount.toFixed(2),
                method: payment.method,
                referenceNumber: payment.referenceNumber,
                balanceAfter: metrics.balanceDue,
              },
            },
          });

          await recordAuditEvent(tx, {
            actorUserId: req.auth!.userId,
            actorEmail: req.auth!.email,
            actorRole: req.auth!.platformRole,
            businessId,
            action: 'PAYMENT_RECORDED',
            resourceType: 'Payment',
            resourceId: payment.id,
            ipAddress: req.clientIp,
            requestId: req.requestId,
            metadata: {
              invoiceId: invoice.id,
              invoiceNumber: invoice.invoiceNumber,
              amount: payAmount.toFixed(2),
              method: payment.method,
              receiptNumber,
            },
          });

          return {
            payment: {
              ...payment,
              amount: payment.amount.toFixed(2),
              reversedAmount: payment.reversedAmount.toFixed(2),
            },
            receipt,
            invoice: {
              ...updatedInvoice,
              grandTotal: updatedInvoice.grandTotal.toFixed(2),
              creditedTotal: updatedInvoice.creditedTotal.toFixed(2),
              paidTotal: updatedInvoice.paidTotal.toFixed(2),
              balanceDue: updatedInvoice.balanceDue.toFixed(2),
            },
            duplicate: false,
            oldPdfPath,
          };
        });

      if ('oldPdfPath' in result && result.oldPdfPath) {
        await deletePrivateFile(result.oldPdfPath).catch(() => {});
      }
      const { oldPdfPath: _ignoredPdf, ...responseBody } = result as typeof result & { oldPdfPath?: string | null };
      res.status(result.duplicate ? 200 : 201).json(responseBody);
    } catch (err) {
      next(err);
    }
  },
);

// Reverse Payment with Mandatory Reason
paymentsRouter.post(
  '/:id/reverse',
  verifyCsrf,
  requirePermission(PERMISSIONS.PAYMENTS_REVERSE),
  async (req, res, next) => {
    try {
      const input = reversePaymentSchema.parse(req.body);
      const businessId = req.auth!.activeBusinessId!;
      const paymentId = String(req.params.id);
      const idempotencyKey =
        req.header('idempotency-key') || input.idempotencyKey || undefined;

      const result = await runSerializableWithRetry(async (tx) => {
          if (idempotencyKey) {
            const existingRev = await tx.paymentReversal.findFirst({
              where: { businessId, idempotencyKey },
            });
            if (existingRev) return { reversal: existingRev, duplicate: true };
          }

          const payment = await tx.payment.findFirst({
            where: { id: paymentId, businessId },
            include: { invoice: true },
          });
          if (!payment) throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Payment not found');

          const revAmount = new Decimal(input.amount).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
          if (revAmount.lte(0)) {
            throw new AppError(400, 'INVALID_AMOUNT', 'Reversal amount must be greater than zero');
          }
          const reversible = new Decimal(payment.amount.toString()).minus(
            payment.reversedAmount.toString(),
          );
          if (revAmount.gt(reversible)) {
            throw new AppError(
              400,
              'REVERSAL_EXCEEDS_PAYMENT',
              `Reversal (${revAmount.toFixed(2)}) exceeds remaining reversible amount (${reversible.toFixed(2)})`,
            );
          }

          const reversal = await tx.paymentReversal.create({
            data: {
              businessId,
              paymentId: payment.id,
              reversedById: req.auth!.userId,
              amount: revAmount.toFixed(2),
              reason: input.reason,
              idempotencyKey: idempotencyKey ?? null,
            },
          });

          const newReversed = new Decimal(payment.reversedAmount.toString()).plus(revAmount);
          await tx.payment.update({
            where: { id: payment.id },
            data: { reversedAmount: newReversed.toFixed(2) },
          });

          // Recalculate invoice net paid & balance due
          const invoice = payment.invoice;
          const newPaidTotal = Decimal.max(
            new Decimal(0),
            new Decimal(invoice.paidTotal.toString()).minus(revAmount),
          );
          const metrics = derivePaymentMetrics({
            grandTotal: invoice.grandTotal.toString(),
            creditedTotal: invoice.creditedTotal.toString(),
            paidTotal: newPaidTotal,
            status: invoice.status,
            dueDate: invoice.dueDate,
          });

          const oldPdfPath = invoice.pdfPath;
          await tx.invoice.update({
            where: { id: invoice.id },
            data: {
              paidTotal: newPaidTotal.toFixed(2),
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
            action: 'PAYMENT_REVERSED',
            resourceType: 'Payment',
            resourceId: payment.id,
            ipAddress: req.clientIp,
            requestId: req.requestId,
            metadata: {
              invoiceId: invoice.id,
              amount: revAmount.toFixed(2),
              reason: input.reason,
            },
          });

          return { reversal, duplicate: false, oldPdfPath };
        });

      if ('oldPdfPath' in result && result.oldPdfPath) {
        await deletePrivateFile(result.oldPdfPath).catch(() => {});
      }
      const { oldPdfPath: _ignoredRevPdf, ...revResponseBody } = result as typeof result & { oldPdfPath?: string | null };
      res.status(result.duplicate ? 200 : 201).json(revResponseBody);
    } catch (err) {
      next(err);
    }
  },
);

// Queue Payment Reminder Email/Outbox Entry (Optional Assignment Feature)
paymentsRouter.post(
  '/remind/:invoiceId',
  verifyCsrf,
  requirePermission(PERMISSIONS.PAYMENTS_RECORD),
  async (req, res, next) => {
    try {
      const businessId = req.auth!.activeBusinessId!;
      const invoice = await prisma.invoice.findFirst({
        where: { id: String(req.params.invoiceId), businessId, status: 'ISSUED' },
        include: { customer: true, business: true },
      });
      if (!invoice) throw new AppError(404, 'INVOICE_NOT_FOUND', 'Issued invoice not found');
      if (Number(invoice.balanceDue) <= 0) {
        throw new AppError(400, 'ALREADY_PAID', 'Invoice has zero balance due');
      }

      const recipient = invoice.customer.email || invoice.customer.phone || 'customer';
      const job = await enqueueOutboxJob(prisma, 'PAYMENT_REMINDER', {
        to: invoice.customer.email || 'no-email@customer.local',
        subject: `Payment Reminder: Invoice ${invoice.invoiceNumber} from ${invoice.business.name}`,
        text: `Dear ${invoice.customer.name}, payment of INR ${invoice.balanceDue.toFixed(2)} for invoice ${invoice.invoiceNumber} (due ${invoice.dueDate.toISOString().slice(0, 10)}) is pending.`,
        invoiceId: invoice.id,
        recipient,
      });

      await recordAuditEvent(prisma, {
        actorUserId: req.auth!.userId,
        actorEmail: req.auth!.email,
        actorRole: req.auth!.platformRole,
        businessId,
        action: 'PAYMENT_REMINDER_QUEUED',
        resourceType: 'Invoice',
        resourceId: invoice.id,
        ipAddress: req.clientIp,
        requestId: req.requestId,
      });

      await processPendingOutboxJobs(5).catch(() => {});

      res.status(201).json({ message: 'Payment reminder queued', jobId: job.id });
    } catch (err) {
      next(err);
    }
  },
);

// Download Payment Receipt PDF
paymentsRouter.get('/:id/receipt/pdf', requirePermission(PERMISSIONS.PAYMENTS_READ), async (req, res, next) => {
  try {
    const businessId = req.auth!.activeBusinessId!;
    const payment = await prisma.payment.findFirst({
      where: { id: String(req.params.id), businessId },
      include: {
        receipt: true,
        invoice: { include: { customer: true } },
        business: { include: { settings: true } },
      },
    });

    if (!payment || !payment.receipt) {
      throw new AppError(404, 'RECEIPT_NOT_FOUND', 'Receipt not found');
    }

    const s = payment.business.settings;
    const address = [s?.addressLine1, s?.city, s?.state, s?.pincode].filter(Boolean).join(', ');
    const buf = await generateReceiptPdfBuffer({
      receiptNumber: payment.receipt.receiptNumber,
      businessName: payment.business.name,
      businessAddress: address,
      customerName: payment.invoice.customer.companyName || payment.invoice.customer.name,
      invoiceNumber: payment.invoice.invoiceNumber || '-',
      paymentDate: payment.paymentDate,
      method: payment.method,
      referenceNumber: payment.referenceNumber,
      amount: payment.amount.toFixed(2),
      reversedAmount: payment.reversedAmount.toFixed(2),
      invoiceBalanceDue: payment.invoice.balanceDue.toFixed(2),
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${payment.receipt.receiptNumber.replace(/[^a-zA-Z0-9-_]/g, '_')}.pdf"`,
    );
    res.send(buf);
  } catch (err) {
    next(err);
  }
});
