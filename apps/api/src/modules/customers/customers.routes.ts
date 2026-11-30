import { Router } from 'express';
import { z } from 'zod';
import {
  PERMISSIONS,
  customerSchema,
  extractStateFromGstin,
  getStateByCode,
} from '@viora/shared';
import { prisma } from '../../lib/prisma.js';
import { recordAuditEvent } from '../../lib/audit.js';
import {
  authenticateSession,
  requireActiveBusiness,
  requirePermission,
  verifyCsrf,
} from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';

export const customersRouter = Router();

customersRouter.use(authenticateSession, requireActiveBusiness);

customersRouter.get('/', requirePermission(PERMISSIONS.CUSTOMERS_READ), async (req, res, next) => {
  try {
    const businessId = req.auth!.activeBusinessId!;
    const q = String(req.query.q ?? '').trim();
    const archivedParam = String(req.query.archived ?? 'false');
    const page = Math.max(1, Number(req.query.page ?? 1));
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize ?? 20)));

    const where = {
      businessId,
      ...(archivedParam === 'true'
        ? { isArchived: true }
        : archivedParam === 'false'
          ? { isArchived: false }
          : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: 'insensitive' as const } },
              { companyName: { contains: q, mode: 'insensitive' as const } },
              { phone: { contains: q, mode: 'insensitive' as const } },
              { email: { contains: q, mode: 'insensitive' as const } },
              { gstin: { contains: q, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [total, customers] = await Promise.all([
      prisma.customer.count({ where }),
      prisma.customer.findMany({
        where,
        orderBy: [{ isArchived: 'asc' }, { name: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    const customerIds = customers.map((c) => c.id);
    const balances = customerIds.length
      ? await prisma.invoice.groupBy({
          by: ['customerId'],
          where: {
            businessId,
            customerId: { in: customerIds },
            status: 'ISSUED',
          },
          _sum: { balanceDue: true, grandTotal: true },
          _count: { id: true },
        })
      : [];

    const balanceMap = new Map(
      balances.map((b) => [
        b.customerId,
        {
          outstandingBalance: Number(b._sum.balanceDue ?? 0).toFixed(2),
          totalBilled: Number(b._sum.grandTotal ?? 0).toFixed(2),
          invoiceCount: b._count.id,
        },
      ]),
    );

    res.json({
      items: customers.map((c) => ({
        ...c,
        ...(balanceMap.get(c.id) ?? {
          outstandingBalance: '0.00',
          totalBilled: '0.00',
          invoiceCount: 0,
        }),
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

customersRouter.get('/:id', requirePermission(PERMISSIONS.CUSTOMERS_READ), async (req, res, next) => {
  try {
    const businessId = req.auth!.activeBusinessId!;
    const customer = await prisma.customer.findFirst({
      where: { id: String(req.params.id), businessId },
    });
    if (!customer) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found');

    const invoices = await prisma.invoice.findMany({
      where: { businessId, customerId: customer.id },
      orderBy: { issueDate: 'desc' },
      take: 25,
      select: {
        id: true,
        invoiceNumber: true,
        status: true,
        paymentStatus: true,
        issueDate: true,
        dueDate: true,
        grandTotal: true,
        paidTotal: true,
        creditedTotal: true,
        balanceDue: true,
      },
    });

    const summary = await prisma.invoice.aggregate({
      where: { businessId, customerId: customer.id, status: 'ISSUED' },
      _sum: { grandTotal: true, paidTotal: true, creditedTotal: true, balanceDue: true },
      _count: { id: true },
    });

    res.json({
      customer,
      invoices,
      summary: {
        invoiceCount: summary._count.id,
        totalBilled: Number(summary._sum.grandTotal ?? 0).toFixed(2),
        totalPaid: Number(summary._sum.paidTotal ?? 0).toFixed(2),
        totalCredited: Number(summary._sum.creditedTotal ?? 0).toFixed(2),
        outstandingBalance: Number(summary._sum.balanceDue ?? 0).toFixed(2),
      },
    });
  } catch (err) {
    next(err);
  }
});

customersRouter.post(
  '/',
  verifyCsrf,
  requirePermission(PERMISSIONS.CUSTOMERS_WRITE),
  async (req, res, next) => {
    try {
      const input = customerSchema.parse(req.body);
      const businessId = req.auth!.activeBusinessId!;

      const stateFromGstin = extractStateFromGstin(input.gstin);
      const stateInfo = input.stateCode ? getStateByCode(input.stateCode) : stateFromGstin;

      const customer = await prisma.$transaction(async (tx) => {
        const created = await tx.customer.create({
          data: {
            businessId,
            name: input.name,
            companyName: input.companyName || null,
            phone: input.phone || null,
            email: input.email || null,
            gstin: input.gstin || null,
            pan: input.pan || null,
            stateCode: stateInfo?.code ?? null,
            state: stateInfo?.name ?? null,
            billingAddress: input.billingAddress || null,
            shippingAddress: input.shippingAddress || input.billingAddress || null,
            notes: input.notes || null,
          },
        });

        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          businessId,
          action: 'CUSTOMER_CREATED',
          resourceType: 'Customer',
          resourceId: created.id,
          ipAddress: req.clientIp,
          requestId: req.requestId,
        });
        return created;
      });

      res.status(201).json({ customer });
    } catch (err) {
      next(err);
    }
  },
);

customersRouter.put(
  '/:id',
  verifyCsrf,
  requirePermission(PERMISSIONS.CUSTOMERS_WRITE),
  async (req, res, next) => {
    try {
      const input = customerSchema.parse(req.body);
      const businessId = req.auth!.activeBusinessId!;
      const existing = await prisma.customer.findFirst({
        where: { id: String(req.params.id), businessId },
      });
      if (!existing) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found');

      const stateFromGstin = extractStateFromGstin(input.gstin);
      const stateInfo = input.stateCode ? getStateByCode(input.stateCode) : stateFromGstin;

      const updated = await prisma.$transaction(async (tx) => {
        const cust = await tx.customer.update({
          where: { id: existing.id },
          data: {
            name: input.name,
            companyName: input.companyName || null,
            phone: input.phone || null,
            email: input.email || null,
            gstin: input.gstin || null,
            pan: input.pan || null,
            stateCode: stateInfo?.code ?? null,
            state: stateInfo?.name ?? null,
            billingAddress: input.billingAddress || null,
            shippingAddress: input.shippingAddress || null,
            notes: input.notes || null,
          },
        });

        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          businessId,
          action: 'CUSTOMER_UPDATED',
          resourceType: 'Customer',
          resourceId: cust.id,
          ipAddress: req.clientIp,
          requestId: req.requestId,
        });
        return cust;
      });

      res.json({ customer: updated });
    } catch (err) {
      next(err);
    }
  },
);

customersRouter.post(
  '/:id/archive',
  verifyCsrf,
  requirePermission(PERMISSIONS.CUSTOMERS_WRITE),
  async (req, res, next) => {
    try {
      const { archived } = z.object({ archived: z.boolean().default(true) }).parse(req.body ?? {});
      const businessId = req.auth!.activeBusinessId!;
      const existing = await prisma.customer.findFirst({
        where: { id: String(req.params.id), businessId },
      });
      if (!existing) throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer not found');

      const customer = await prisma.customer.update({
        where: { id: existing.id },
        data: {
          isArchived: archived,
          archivedAt: archived ? new Date() : null,
        },
      });
      await recordAuditEvent(prisma, {
        actorUserId: req.auth!.userId,
        actorEmail: req.auth!.email,
        actorRole: req.auth!.platformRole,
        businessId,
        action: archived ? 'CUSTOMER_ARCHIVED' : 'CUSTOMER_RESTORED',
        resourceType: 'Customer',
        resourceId: customer.id,
        ipAddress: req.clientIp,
        requestId: req.requestId,
      });

      res.json({ customer });
    } catch (err) {
      next(err);
    }
  },
);
