import { Router } from 'express';
import { PERMISSIONS, expenseSchema } from '@viora/shared';
import { prisma } from '../../lib/prisma.js';
import { recordAuditEvent } from '../../lib/audit.js';
import { parseOptionalDate, parsePagination } from '../../lib/query.js';
import {
  authenticateSession,
  requireActiveBusiness,
  requirePermission,
  verifyCsrf,
} from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';

export const expensesRouter = Router();

expensesRouter.use(authenticateSession, requireActiveBusiness);

expensesRouter.get('/', requirePermission(PERMISSIONS.EXPENSES_MANAGE), async (req, res, next) => {
  try {
    const businessId = req.auth!.activeBusinessId!;
    const q = String(req.query.q ?? '').trim();
    const { page, pageSize } = parsePagination(req.query, 50);
    const where = {
      businessId,
      ...(q
        ? {
            OR: [
              { category: { contains: q, mode: 'insensitive' as const } },
              { vendorName: { contains: q, mode: 'insensitive' as const } },
              { reference: { contains: q, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [total, sumAgg, expenses] = await Promise.all([
      prisma.expense.count({ where }),
      prisma.expense.aggregate({ where, _sum: { amount: true } }),
      prisma.expense.findMany({
        where,
        orderBy: { expenseDate: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    res.json({
      items: expenses.map((e) => ({
        ...e,
        amount: e.amount.toFixed(2),
        taxAmount: e.taxAmount.toFixed(2),
      })),
      totalAmount: Number(sumAgg._sum.amount ?? 0).toFixed(2),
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

expensesRouter.post(
  '/',
  verifyCsrf,
  requirePermission(PERMISSIONS.EXPENSES_MANAGE),
  async (req, res, next) => {
    try {
      const input = expenseSchema.parse(req.body);
      const businessId = req.auth!.activeBusinessId!;

      const expenseDate = parseOptionalDate(input.expenseDate, 'expenseDate')!;
      const expense = await prisma.expense.create({
        data: {
          businessId,
          createdById: req.auth!.userId,
          category: input.category,
          vendorName: input.vendorName || null,
          amount: input.amount,
          taxAmount: input.taxAmount,
          expenseDate,
          method: input.method,
          reference: input.reference || null,
          notes: input.notes || null,
        },
      });

      await recordAuditEvent(prisma, {
        actorUserId: req.auth!.userId,
        actorEmail: req.auth!.email,
        actorRole: req.auth!.platformRole,
        businessId,
        action: 'EXPENSE_CREATED',
        resourceType: 'Expense',
        resourceId: expense.id,
        ipAddress: req.clientIp,
        requestId: req.requestId,
      });

      res.status(201).json({ expense });
    } catch (err) {
      next(err);
    }
  },
);

expensesRouter.delete(
  '/:id',
  verifyCsrf,
  requirePermission(PERMISSIONS.EXPENSES_MANAGE),
  async (req, res, next) => {
    try {
      const businessId = req.auth!.activeBusinessId!;
      const existing = await prisma.expense.findFirst({
        where: { id: String(req.params.id), businessId },
      });
      if (!existing) throw new AppError(404, 'EXPENSE_NOT_FOUND', 'Expense not found');

      await prisma.expense.delete({ where: { id: existing.id } });
      res.json({ message: 'Expense deleted' });
    } catch (err) {
      next(err);
    }
  },
);
