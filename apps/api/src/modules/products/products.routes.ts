import { Router } from 'express';
import { z } from 'zod';
import { PERMISSIONS, productSchema } from '@viora/shared';
import { prisma } from '../../lib/prisma.js';
import { recordAuditEvent } from '../../lib/audit.js';
import { parsePagination } from '../../lib/query.js';
import {
  authenticateSession,
  requireActiveBusiness,
  requirePermission,
  verifyCsrf,
} from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';

export const productsRouter = Router();

productsRouter.use(authenticateSession, requireActiveBusiness);

productsRouter.get('/', requirePermission(PERMISSIONS.PRODUCTS_READ), async (req, res, next) => {
  try {
    const businessId = req.auth!.activeBusinessId!;
    const q = String(req.query.q ?? '').trim();
    const type = String(req.query.type ?? 'ALL').toUpperCase();
    const archivedParam = String(req.query.archived ?? 'false');
    const lowStockOnly = req.query.lowStock === 'true';
    const { page, pageSize } = parsePagination(req.query, 25);

    let lowStockIds: string[] | undefined;
    if (lowStockOnly) {
      const matching = await prisma.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM products
        WHERE business_id = ${businessId}
          AND track_stock = true
          AND stock_quantity <= low_stock_threshold
      `;
      lowStockIds = matching.map((m) => m.id);
    }

    const where = {
      businessId,
      ...(lowStockIds !== undefined ? { id: { in: lowStockIds } } : {}),
      ...(archivedParam === 'true'
        ? { isArchived: true }
        : archivedParam === 'false'
          ? { isArchived: false }
          : {}),
      ...(type === 'PRODUCT' || type === 'SERVICE' ? { type: type as 'PRODUCT' | 'SERVICE' } : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: 'insensitive' as const } },
              { sku: { contains: q, mode: 'insensitive' as const } },
              { hsnSac: { contains: q, mode: 'insensitive' as const } },
              { description: { contains: q, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      prisma.product.count({ where }),
      prisma.product.findMany({
        where,
        orderBy: [{ isArchived: 'asc' }, { name: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    res.json({
      items: items.map((p) => ({
        ...p,
        price: Number(p.price).toFixed(2),
        taxRate: Number(p.taxRate).toFixed(2),
        stockQuantity: Number(p.stockQuantity),
        lowStockThreshold: Number(p.lowStockThreshold),
        isLowStock:
          p.trackStock && Number(p.stockQuantity) <= Number(p.lowStockThreshold),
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

productsRouter.post(
  '/',
  verifyCsrf,
  requirePermission(PERMISSIONS.PRODUCTS_WRITE),
  async (req, res, next) => {
    try {
      const input = productSchema.parse(req.body);
      const businessId = req.auth!.activeBusinessId!;

      const product = await prisma.$transaction(async (tx) => {
        const created = await tx.product.create({
          data: {
            businessId,
            type: input.type,
            sku: input.sku || null,
            name: input.name,
            description: input.description || null,
            unit: input.unit,
            price: input.price,
            taxRate: input.taxRate,
            hsnSac: input.hsnSac || null,
            trackStock: input.type === 'SERVICE' ? false : input.trackStock,
            stockQuantity: input.type === 'SERVICE' ? 0 : input.stockQuantity,
            lowStockThreshold: input.lowStockThreshold,
          },
        });

        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          businessId,
          action: 'PRODUCT_CREATED',
          resourceType: 'Product',
          resourceId: created.id,
          ipAddress: req.clientIp,
          requestId: req.requestId,
        });
        return created;
      });

      res.status(201).json({ product });
    } catch (err) {
      next(err);
    }
  },
);

productsRouter.put(
  '/:id',
  verifyCsrf,
  requirePermission(PERMISSIONS.PRODUCTS_WRITE),
  async (req, res, next) => {
    try {
      const input = productSchema.parse(req.body);
      const businessId = req.auth!.activeBusinessId!;
      const existing = await prisma.product.findFirst({
        where: { id: String(req.params.id), businessId },
      });
      if (!existing) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');

      const product = await prisma.$transaction(async (tx) => {
        const updated = await tx.product.update({
          where: { id: existing.id },
          data: {
            type: input.type,
            sku: input.sku || null,
            name: input.name,
            description: input.description || null,
            unit: input.unit,
            price: input.price,
            taxRate: input.taxRate,
            hsnSac: input.hsnSac || null,
            trackStock: input.type === 'SERVICE' ? false : input.trackStock,
            stockQuantity: input.type === 'SERVICE' ? 0 : input.stockQuantity,
            lowStockThreshold: input.lowStockThreshold,
          },
        });

        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          businessId,
          action: 'PRODUCT_UPDATED',
          resourceType: 'Product',
          resourceId: updated.id,
          ipAddress: req.clientIp,
          requestId: req.requestId,
        });
        return updated;
      });

      res.json({ product });
    } catch (err) {
      next(err);
    }
  },
);

productsRouter.post(
  '/:id/archive',
  verifyCsrf,
  requirePermission(PERMISSIONS.PRODUCTS_WRITE),
  async (req, res, next) => {
    try {
      const { archived } = z.object({ archived: z.boolean().default(true) }).parse(req.body ?? {});
      const businessId = req.auth!.activeBusinessId!;
      const existing = await prisma.product.findFirst({
        where: { id: String(req.params.id), businessId },
      });
      if (!existing) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');

      const product = await prisma.product.update({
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
        action: archived ? 'PRODUCT_ARCHIVED' : 'PRODUCT_RESTORED',
        resourceType: 'Product',
        resourceId: product.id,
        ipAddress: req.clientIp,
        requestId: req.requestId,
      });

      res.json({ product });
    } catch (err) {
      next(err);
    }
  },
);
