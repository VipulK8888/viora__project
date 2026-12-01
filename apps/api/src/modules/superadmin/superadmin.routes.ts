import { Router } from 'express';
import { Prisma } from '@prisma/client';
import multer from 'multer';
import { z } from 'zod';
import {
  PERMISSIONS,
  accessDecisionSchema,
  passwordSchema,
  subscriptionConfigSchema,
} from '@viora/shared';
import { env, shouldExposeOutboxPreviewToken } from '../../config/env.js';
import { prisma } from '../../lib/prisma.js';
import { recordAuditEvent } from '../../lib/audit.js';
import { hashPassword, randomToken, sha256 } from '../../lib/crypto.js';
import { enqueueOutboxJob, processPendingOutboxJobs } from '../../lib/outbox.js';
import {
  contentTypeFromStorageKey,
  deletePrivateFile,
  detectImageExtension,
  readPrivateFile,
  savePrivateFile,
} from '../../lib/storage.js';
import { SUBSCRIPTION_CONFIG_KEY, getSubscriptionConfig } from '../../lib/subscription.js';
import {
  authenticateSession,
  requirePermission,
  requirePortal,
  requireRecentReauth,
  verifyCsrf,
} from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { invalidateFeatureFlagsCache } from '../auth/auth.routes.js';

export const superadminRouter = Router();

const qrUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/png', 'image/jpeg', 'image/webp'];
    if (!allowed.includes(file.mimetype)) {
      cb(new AppError(400, 'INVALID_FILE_TYPE', 'QR image must be PNG, JPEG, or WebP'));
      return;
    }
    cb(null, true);
  },
});

superadminRouter.use(authenticateSession, requirePortal(['SUPER_ADMIN']));

// Global Governance Dashboard (Tenant volume explicitly distinguished from platform revenue)
superadminRouter.get('/dashboard', requirePermission(PERMISSIONS.SUPERADMIN_DASHBOARD), async (_req, res, next) => {
  try {
    const now = new Date();
    const [
      activeBusinesses,
      suspendedBusinesses,
      closedBusinesses,
      totalUsers,
      totalAdmins,
      freeUsers,
      paidUsers,
      pendingSubscriptionAgg,
      pendingApprovals,
      pendingPrivacy,
      openTickets,
      escalatedTickets,
      invoiceStats,
      monthlyBusinesses,
      failedOutbox,
    ] = await Promise.all([
      prisma.business.count({ where: { status: 'ACTIVE' } }),
      prisma.business.count({ where: { status: 'SUSPENDED' } }),
      prisma.business.count({ where: { status: 'CLOSED' } }),
      prisma.user.count({ where: { platformRole: 'USER' } }),
      prisma.user.count({ where: { platformRole: 'ADMIN' } }),
      prisma.business.count({
        where: {
          OR: [
            { subscriptionPlan: 'FREE' },
            { subscriptionPlan: 'PAID', subscriptionExpiresAt: { lte: now } },
          ],
        },
      }),
      prisma.business.count({
        where: {
          subscriptionPlan: 'PAID',
          OR: [{ subscriptionExpiresAt: null }, { subscriptionExpiresAt: { gt: now } }],
        },
      }),
      prisma.subscriptionPayment.aggregate({
        where: { status: 'PENDING' },
        _count: { id: true },
        _sum: { amount: true },
      }),
      prisma.accessRequest.count({ where: { status: 'PENDING' } }),
      prisma.privacyRequest.count({ where: { status: { in: ['PENDING', 'IN_REVIEW'] } } }),
      prisma.supportTicket.count({ where: { status: { in: ['OPEN', 'IN_PROGRESS'] } } }),
      prisma.supportTicket.count({ where: { status: 'ESCALATED' } }),
      prisma.invoice.aggregate({
        where: { status: 'ISSUED' },
        _count: { id: true },
        _sum: { grandTotal: true },
      }),
      prisma.business.findMany({
        select: { createdAt: true },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.outboxJob.count({ where: { status: 'FAILED' } }),
    ]);

    const growthMap = new Map<string, number>();
    for (const b of monthlyBusinesses) {
      const m = b.createdAt.toISOString().slice(0, 7);
      growthMap.set(m, (growthMap.get(m) ?? 0) + 1);
    }

    res.json({
      kpis: {
        activeBusinesses,
        suspendedBusinesses,
        closedBusinesses,
        totalUsers,
        totalAdmins,
        freeUsers,
        paidUsers,
        pendingSubscriptionPayments: pendingSubscriptionAgg._count.id,
        pendingSubscriptionAmount: Number(pendingSubscriptionAgg._sum.amount ?? 0).toFixed(2),
        pendingApprovals,
        pendingPrivacy,
        openTickets,
        escalatedTickets,
        totalIssuedInvoices: invoiceStats._count.id,
        tenantProcessedVolume: Number(invoiceStats._sum.grandTotal ?? 0).toFixed(2),
        volumeNote: 'Aggregate Tenant Processed Volume (Not Platform Revenue)',
        failedOutbox,
      },
      tenantGrowth: Array.from(growthMap.entries()).map(([month, count]) => ({
        month,
        newTenants: count,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// Admin Management (S01)
superadminRouter.get('/admins', requirePermission(PERMISSIONS.SUPERADMIN_ADMINS_MANAGE), async (_req, res, next) => {
  try {
    const [admins, invitations] = await Promise.all([
      prisma.user.findMany({
        where: { platformRole: { in: ['ADMIN', 'SUPER_ADMIN'] } },
        select: {
          id: true,
          name: true,
          email: true,
          platformRole: true,
          status: true,
          mfaEnabled: true,
          lastLoginAt: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.invitation.findMany({
        where: { targetType: 'PLATFORM_ADMIN', acceptedAt: null, revokedAt: null },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    res.json({ admins, invitations });
  } catch (err) {
    next(err);
  }
});

superadminRouter.post(
  '/admins',
  verifyCsrf,
  requirePermission(PERMISSIONS.SUPERADMIN_ADMINS_MANAGE),
  requireRecentReauth,
  async (req, res, next) => {
    try {
      const input = z
        .object({
          name: z.string().trim().min(2, 'Name is required').max(120),
          email: z.string().trim().toLowerCase().email('Valid email required'),
          password: passwordSchema,
        })
        .parse(req.body);

      const existing = await prisma.user.findUnique({ where: { email: input.email } });
      if (existing) {
        throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists');
      }

      const passwordHash = await hashPassword(input.password);
      const admin = await prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            name: input.name,
            email: input.email,
            passwordHash,
            platformRole: 'ADMIN',
            status: 'ACTIVE',
            emailVerifiedAt: new Date(),
          },
          select: {
            id: true,
            name: true,
            email: true,
            platformRole: true,
            status: true,
            mfaEnabled: true,
            lastLoginAt: true,
            createdAt: true,
          },
        });

        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          action: 'ADMIN_CREATED',
          resourceType: 'User',
          resourceId: created.id,
          ipAddress: req.clientIp,
          requestId: req.requestId,
          metadata: { email: created.email },
        });

        return created;
      });

      res.status(201).json({ admin });
    } catch (err) {
      next(err);
    }
  },
);

superadminRouter.post(
  '/admins/invite',
  verifyCsrf,
  requirePermission(PERMISSIONS.SUPERADMIN_ADMINS_MANAGE),
  requireRecentReauth,
  async (req, res, next) => {
    try {
      const { email } = z.object({ email: z.string().trim().toLowerCase().email() }).parse(req.body);
      const rawToken = randomToken(24);
      const invitation = await prisma.$transaction(async (tx) => {
        const created = await tx.invitation.create({
          data: {
            email,
            targetType: 'PLATFORM_ADMIN',
            platformRole: 'ADMIN',
            invitedById: req.auth!.userId,
            tokenHash: sha256(rawToken),
            expiresAt: new Date(Date.now() + 48 * 60 * 60 * 1000),
          },
        });
        await enqueueOutboxJob(tx, 'ADMIN_INVITE', {
          to: email,
          subject: 'Viora Bills — Platform Admin Invitation',
          text: `You have been invited as a Platform Operations Admin. Accept invite: ${env.APP_ORIGIN}/accept-invite?token=${rawToken}`,
        });
        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          action: 'ADMIN_INVITED',
          resourceType: 'Invitation',
          resourceId: created.id,
          ipAddress: req.clientIp,
          requestId: req.requestId,
          metadata: { email },
        });
        return created;
      });

      await processPendingOutboxJobs(5);
      res.status(201).json({
        invitation,
        ...(shouldExposeOutboxPreviewToken() ? { devInviteToken: rawToken } : {}),
      });
    } catch (err) {
      next(err);
    }
  },
);

superadminRouter.patch(
  '/admins/:id/status',
  verifyCsrf,
  requirePermission(PERMISSIONS.SUPERADMIN_ADMINS_MANAGE),
  requireRecentReauth,
  async (req, res, next) => {
    try {
      const targetId = String(req.params.id);
      if (targetId === req.auth!.userId) {
        throw new AppError(400, 'CANNOT_DEACTIVATE_SELF', 'You cannot deactivate your own Super Admin account');
      }
      const { status } = z.object({ status: z.enum(['ACTIVE', 'DISABLED']) }).parse(req.body);
      const target = await prisma.user.findUnique({ where: { id: targetId } });
      if (!target || target.platformRole === 'USER') {
        throw new AppError(404, 'ADMIN_NOT_FOUND', 'Administrator not found');
      }

      const updated = await prisma.$transaction(async (tx) => {
        const u = await tx.user.update({
          where: { id: targetId },
          data: { status },
          select: { id: true, name: true, email: true, platformRole: true, status: true },
        });
        if (status === 'DISABLED') {
          await tx.session.updateMany({
            where: { userId: targetId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }
        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          action: `ADMIN_${status}`,
          resourceType: 'User',
          resourceId: targetId,
          ipAddress: req.clientIp,
          requestId: req.requestId,
        });
        return u;
      });

      res.json({ admin: updated });
    } catch (err) {
      next(err);
    }
  },
);

// Governance Approvals: Suspension / Reactivation / Exceptional Support Access (S02)
superadminRouter.get('/access-requests', requirePermission(PERMISSIONS.SUPERADMIN_ACCESS_DECIDE), async (req, res, next) => {
  try {
    const status = String(req.query.status ?? '').toUpperCase();
    const requests = await prisma.accessRequest.findMany({
      where:
        status && ['PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'REVOKED'].includes(status)
          ? { status: status as 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED' | 'REVOKED' }
          : {},
      include: {
        business: { select: { id: true, name: true, status: true, owner: { select: { email: true } } } },
        requestedByAdmin: { select: { id: true, name: true, email: true } },
        decidedBySuperAdmin: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ requests });
  } catch (err) {
    next(err);
  }
});

superadminRouter.post(
  '/access-requests/:id/decide',
  verifyCsrf,
  requirePermission(PERMISSIONS.SUPERADMIN_ACCESS_DECIDE),
  requireRecentReauth,
  async (req, res, next) => {
    try {
      const input = accessDecisionSchema.parse(req.body);
      const request = await prisma.accessRequest.findUnique({
        where: { id: String(req.params.id) },
        include: { business: true },
      });
      if (!request) throw new AppError(404, 'REQUEST_NOT_FOUND', 'Governance request not found');
      if (request.status !== 'PENDING') {
        throw new AppError(409, 'ALREADY_DECIDED', 'This request has already been decided');
      }

      const now = new Date();
      const updated = await prisma.$transaction(async (tx) => {
        const expiresAt =
          input.decision === 'APPROVE' && request.type === 'SENSITIVE_SUPPORT_ACCESS'
            ? new Date(now.getTime() + (request.durationMinutes ?? 60) * 60 * 1000)
            : null;

        const decided = await tx.accessRequest.update({
          where: { id: request.id },
          data: {
            status: input.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED',
            decidedBySuperAdminId: req.auth!.userId,
            decisionNote: input.decisionNote,
            decidedAt: now,
            expiresAt,
          },
        });

        if (input.decision === 'APPROVE') {
          if (request.type === 'SUSPENSION') {
            await tx.business.update({
              where: { id: request.businessId },
              data: {
                status: 'SUSPENDED',
                suspensionReason: request.reason,
                suspendedAt: now,
              },
            });
            // Revoke all active sessions of business members
            const members = await tx.businessMembership.findMany({
              where: { businessId: request.businessId },
              select: { userId: true },
            });
            await tx.session.updateMany({
              where: {
                userId: { in: members.map((m) => m.userId) },
                activeBusinessId: request.businessId,
                revokedAt: null,
              },
              data: { revokedAt: now },
            });
            await tx.notification.create({
              data: {
                userId: request.business.ownerId,
                businessId: request.businessId,
                type: 'GOVERNANCE',
                title: 'Business Workspace Suspended',
                message: `Reason: ${request.reason}`,
              },
            });
          } else if (request.type === 'REACTIVATION') {
            await tx.business.update({
              where: { id: request.businessId },
              data: {
                status: 'ACTIVE',
                suspensionReason: null,
                suspendedAt: null,
              },
            });
            await tx.notification.create({
              data: {
                userId: request.business.ownerId,
                businessId: request.businessId,
                type: 'GOVERNANCE',
                title: 'Business Workspace Reactivated',
                message: input.decisionNote,
              },
            });
          }
        }

        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          businessId: request.businessId,
          action: `GOVERNANCE_REQUEST_${input.decision}D`,
          resourceType: 'AccessRequest',
          resourceId: request.id,
          ipAddress: req.clientIp,
          requestId: req.requestId,
          metadata: { type: request.type, decisionNote: input.decisionNote },
        });

        return decided;
      });

      res.json({ request: updated });
    } catch (err) {
      next(err);
    }
  },
);

superadminRouter.post(
  '/access-requests/:id/revoke',
  verifyCsrf,
  requirePermission(PERMISSIONS.SUPERADMIN_ACCESS_DECIDE),
  async (req, res, next) => {
    try {
      const existing = await prisma.accessRequest.findUnique({
        where: { id: String(req.params.id) },
      });
      if (!existing) throw new AppError(404, 'REQUEST_NOT_FOUND', 'Access request not found');
      if (existing.status !== 'APPROVED') {
        throw new AppError(409, 'INVALID_STATUS', 'Only approved access grants can be revoked');
      }
      const updated = await prisma.accessRequest.update({
        where: { id: existing.id },
        data: { status: 'REVOKED', expiresAt: new Date() },
      });
      await recordAuditEvent(prisma, {
        actorUserId: req.auth!.userId,
        actorEmail: req.auth!.email,
        actorRole: req.auth!.platformRole,
        businessId: updated.businessId,
        action: 'EXCEPTIONAL_ACCESS_REVOKED',
        resourceType: 'AccessRequest',
        resourceId: updated.id,
        ipAddress: req.clientIp,
        requestId: req.requestId,
      });
      res.json({ request: updated });
    } catch (err) {
      next(err);
    }
  },
);

// Privacy Requests Governance (Data Export / Account Closure)
superadminRouter.get('/privacy-requests', requirePermission(PERMISSIONS.SUPERADMIN_PRIVACY_DECIDE), async (_req, res, next) => {
  try {
    const requests = await prisma.privacyRequest.findMany({
      include: {
        business: { select: { id: true, name: true, status: true } },
        requestedBy: { select: { id: true, name: true, email: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ requests });
  } catch (err) {
    next(err);
  }
});

superadminRouter.post(
  '/privacy-requests/:id/process',
  verifyCsrf,
  requirePermission(PERMISSIONS.SUPERADMIN_PRIVACY_DECIDE),
  requireRecentReauth,
  async (req, res, next) => {
    try {
      const { status, resolutionNote } = z
        .object({
          status: z.enum(['COMPLETED', 'REJECTED']),
          resolutionNote: z.string().trim().min(5).max(1000),
        })
        .parse(req.body);

      const pr = await prisma.privacyRequest.findUnique({
        where: { id: String(req.params.id) },
      });
      if (!pr) throw new AppError(404, 'REQUEST_NOT_FOUND', 'Privacy request not found');
      if (pr.status !== 'PENDING' && pr.status !== 'IN_REVIEW') {
        throw new AppError(409, 'ALREADY_PROCESSED', 'This privacy request has already been processed');
      }

      let exportKey: string | null = pr.exportStorageKey;
      if (status === 'COMPLETED' && pr.type === 'DATA_EXPORT') {
        const [business, customers, products, invoices, payments] = await Promise.all([
          prisma.business.findUnique({ where: { id: pr.businessId }, include: { settings: true } }),
          prisma.customer.findMany({ where: { businessId: pr.businessId } }),
          prisma.product.findMany({ where: { businessId: pr.businessId } }),
          prisma.invoice.findMany({ where: { businessId: pr.businessId }, include: { items: true } }),
          prisma.payment.findMany({ where: { businessId: pr.businessId } }),
        ]);
        const bundle = JSON.stringify(
          { exportedAt: new Date().toISOString(), business, customers, products, invoices, payments },
          null,
          2,
        );
        exportKey = await savePrivateFile('exports', '.json', Buffer.from(bundle, 'utf8'));
      }

      const updated = await prisma.$transaction(async (tx) => {
        if (status === 'COMPLETED' && pr.type === 'ACCOUNT_CLOSURE') {
          await tx.business.update({
            where: { id: pr.businessId },
            data: { status: 'CLOSED', suspensionReason: `Closed: ${resolutionNote}` },
          });
          const members = await tx.businessMembership.findMany({
            where: { businessId: pr.businessId },
            select: { userId: true },
          });
          await tx.session.updateMany({
            where: { userId: { in: members.map((m) => m.userId) }, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }

        const saved = await tx.privacyRequest.update({
          where: { id: pr.id },
          data: {
            status,
            resolutionNote,
            handledById: req.auth!.userId,
            exportStorageKey: exportKey,
          },
        });

        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          businessId: pr.businessId,
          action: `PRIVACY_REQUEST_${status}`,
          resourceType: 'PrivacyRequest',
          resourceId: pr.id,
          ipAddress: req.clientIp,
          requestId: req.requestId,
        });
        return saved;
      });

      res.json({ request: updated });
    } catch (err) {
      next(err);
    }
  },
);

// Roles & Permission Matrix (S02)
superadminRouter.get('/roles', requirePermission(PERMISSIONS.SUPERADMIN_ROLES_VIEW), async (_req, res, next) => {
  try {
    const [roles, permissions] = await Promise.all([
      prisma.role.findMany({
        include: { rolePermissions: { include: { permission: true } } },
        orderBy: [{ scope: 'asc' }, { name: 'asc' }],
      }),
      prisma.permission.findMany({ orderBy: [{ module: 'asc' }, { code: 'asc' }] }),
    ]);

    res.json({
      roles: roles.map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        description: r.description,
        scope: r.scope,
        permissions: r.rolePermissions.map((rp) => rp.permission.code),
      })),
      permissions,
    });
  } catch (err) {
    next(err);
  }
});

// Platform Settings & Feature Flags (S03 / S04)
superadminRouter.get('/settings', requirePermission(PERMISSIONS.SUPERADMIN_SETTINGS_MANAGE), async (_req, res, next) => {
  try {
    const settings = await prisma.platformSetting.findMany({ orderBy: { key: 'asc' } });
    res.json({ settings });
  } catch (err) {
    next(err);
  }
});

superadminRouter.put(
  '/settings/:key',
  verifyCsrf,
  requirePermission(PERMISSIONS.SUPERADMIN_SETTINGS_MANAGE),
  requireRecentReauth,
  async (req, res, next) => {
    try {
      const key = String(req.params.key);
      const { valueJson, description } = z
        .object({
          valueJson: z.record(z.unknown()),
          description: z.string().optional(),
        })
        .parse(req.body);

      const saved = await prisma.$transaction(async (tx) => {
        const s = await tx.platformSetting.upsert({
          where: { key },
          create: {
            key,
            valueJson: valueJson as Prisma.InputJsonValue,
            description: description ?? null,
            updatedById: req.auth!.userId,
          },
          update: {
            valueJson: valueJson as Prisma.InputJsonValue,
            ...(description !== undefined ? { description } : {}),
            updatedById: req.auth!.userId,
          },
        });
        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          action: 'PLATFORM_SETTING_UPDATED',
          resourceType: 'PlatformSetting',
          resourceId: key,
          ipAddress: req.clientIp,
          requestId: req.requestId,
          metadata: valueJson,
        });
        return s;
      });

      if (key === 'feature_flags') {
        invalidateFeatureFlagsCache();
      }
      res.json({ setting: saved });
    } catch (err) {
      next(err);
    }
  },
);

// Security Sessions & Audit Log (S01 / S03)
superadminRouter.get('/sessions', requirePermission(PERMISSIONS.SUPERADMIN_SESSIONS_REVOKE), async (_req, res, next) => {
  try {
    const sessions = await prisma.session.findMany({
      where: { revokedAt: null, expiresAt: { gt: new Date() } },
      include: {
        user: { select: { id: true, name: true, email: true, platformRole: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json({ sessions });
  } catch (err) {
    next(err);
  }
});

superadminRouter.post(
  '/sessions/:id/revoke',
  verifyCsrf,
  requirePermission(PERMISSIONS.SUPERADMIN_SESSIONS_REVOKE),
  async (req, res, next) => {
    try {
      const sessionId = String(req.params.id);
      if (sessionId === req.auth!.sessionId) {
        throw new AppError(400, 'CANNOT_REVOKE_CURRENT', 'Use logout to end your current session');
      }
      await prisma.session.update({
        where: { id: sessionId },
        data: { revokedAt: new Date() },
      });
      await recordAuditEvent(prisma, {
        actorUserId: req.auth!.userId,
        actorEmail: req.auth!.email,
        actorRole: req.auth!.platformRole,
        action: 'SESSION_REVOKED_BY_SUPERADMIN',
        resourceType: 'Session',
        resourceId: sessionId,
        ipAddress: req.clientIp,
        requestId: req.requestId,
      });
      res.json({ message: 'Session revoked' });
    } catch (err) {
      next(err);
    }
  },
);

superadminRouter.get('/audit', requirePermission(PERMISSIONS.SUPERADMIN_AUDIT_READ), async (req, res, next) => {
  try {
    const action = String(req.query.action ?? '').trim();
    const role = String(req.query.role ?? '').toUpperCase();
    const events = await prisma.auditEvent.findMany({
      where: {
        ...(action ? { action: { contains: action, mode: 'insensitive' } } : {}),
        ...(role && ['USER', 'ADMIN', 'SUPER_ADMIN'].includes(role)
          ? { actorRole: role as 'USER' | 'ADMIN' | 'SUPER_ADMIN' }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    res.json({ events });
  } catch (err) {
    next(err);
  }
});

superadminRouter.get('/system-health', requirePermission(PERMISSIONS.SUPERADMIN_DASHBOARD), async (_req, res, next) => {
  try {
    const dbStart = Date.now();
    await prisma.$queryRaw`SELECT 1`;
    const dbLatencyMs = Date.now() - dbStart;

    const [backupSetting, outboxPending, outboxFailed, outboxDone] = await Promise.all([
      prisma.platformSetting.findUnique({ where: { key: 'backup_policy' } }),
      prisma.outboxJob.count({ where: { status: 'PENDING' } }),
      prisma.outboxJob.count({ where: { status: 'FAILED' } }),
      prisma.outboxJob.count({ where: { status: 'COMPLETED' } }),
    ]);

    res.json({
      database: { status: 'HEALTHY', latencyMs: dbLatencyMs },
      outbox: { pending: outboxPending, failed: outboxFailed, completed: outboxDone },
      uptimeSeconds: Math.round(process.uptime()),
      backupPolicy: backupSetting?.valueJson ?? {
        rpoHours: 24,
        rtoHours: 4,
        lastVerifiedAt: new Date().toISOString(),
      },
    });
  } catch (err) {
    next(err);
  }
});

// Super Admin Exclusive: Subscription Pricing & Payment QR Management
superadminRouter.get(
  '/subscription/config',
  requirePermission(PERMISSIONS.SUPERADMIN_SUBSCRIPTION_CONFIG),
  async (_req, res, next) => {
    try {
      const config = await getSubscriptionConfig();
      res.json({
        config: {
          planName: config.planName,
          priceInr: config.priceInr,
          durationDays: config.durationDays,
          upiId: config.upiId,
          hasQrCode: Boolean(config.qrStorageKey),
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

superadminRouter.put(
  '/subscription/config',
  verifyCsrf,
  requirePermission(PERMISSIONS.SUPERADMIN_SUBSCRIPTION_CONFIG),
  requireRecentReauth,
  async (req, res, next) => {
    try {
      const input = subscriptionConfigSchema.parse(req.body);
      const current = await getSubscriptionConfig();
      const nextValue = {
        planName: input.planName,
        priceInr: Number(input.priceInr).toFixed(2),
        durationDays: input.durationDays,
        upiId: input.upiId || null,
        qrStorageKey: current.qrStorageKey,
      };

      await prisma.$transaction(async (tx) => {
        await tx.platformSetting.upsert({
          where: { key: SUBSCRIPTION_CONFIG_KEY },
          create: {
            key: SUBSCRIPTION_CONFIG_KEY,
            description: 'Subscription plan pricing and payment QR configuration (Super Admin only)',
            valueJson: nextValue as unknown as Prisma.InputJsonValue,
            updatedById: req.auth!.userId,
          },
          update: {
            valueJson: nextValue as unknown as Prisma.InputJsonValue,
            updatedById: req.auth!.userId,
          },
        });

        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          action: 'SUBSCRIPTION_CONFIG_UPDATED',
          resourceType: 'PlatformSetting',
          resourceId: SUBSCRIPTION_CONFIG_KEY,
          ipAddress: req.clientIp,
          requestId: req.requestId,
          metadata: {
            planName: nextValue.planName,
            priceInr: nextValue.priceInr,
            durationDays: nextValue.durationDays,
          },
        });
      });

      res.json({
        config: {
          planName: nextValue.planName,
          priceInr: nextValue.priceInr,
          durationDays: nextValue.durationDays,
          upiId: nextValue.upiId,
          hasQrCode: Boolean(nextValue.qrStorageKey),
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

superadminRouter.get(
  '/subscription/qr',
  requirePermission(PERMISSIONS.SUPERADMIN_SUBSCRIPTION_CONFIG),
  async (_req, res, next) => {
    try {
      const config = await getSubscriptionConfig();
      if (!config.qrStorageKey) {
        throw new AppError(404, 'QR_NOT_CONFIGURED', 'Payment QR code is not configured yet');
      }
      const buffer = await readPrivateFile(config.qrStorageKey);
      res.setHeader('Content-Type', contentTypeFromStorageKey(config.qrStorageKey));
      res.setHeader('Cache-Control', 'no-store');
      res.send(buffer);
    } catch (err) {
      next(err);
    }
  },
);

superadminRouter.post(
  '/subscription/qr',
  verifyCsrf,
  requirePermission(PERMISSIONS.SUPERADMIN_SUBSCRIPTION_CONFIG),
  requireRecentReauth,
  qrUpload.single('qr'),
  async (req, res, next) => {
    try {
      if (!req.file) {
        throw new AppError(400, 'FILE_REQUIRED', 'Please select a QR code image file');
      }
      const ext = detectImageExtension(req.file.buffer, req.file.mimetype);
      if (!ext) {
        throw new AppError(400, 'INVALID_FILE_TYPE', 'File signature does not match PNG, JPEG, or WebP');
      }

      const storageKey = await savePrivateFile('qr', ext, req.file.buffer, req.file.mimetype);
      const current = await getSubscriptionConfig();
      const prevQrKey = current.qrStorageKey;
      const nextValue = {
        ...current,
        qrStorageKey: storageKey,
      };

      await prisma.$transaction(async (tx) => {
        await tx.platformSetting.upsert({
          where: { key: SUBSCRIPTION_CONFIG_KEY },
          create: {
            key: SUBSCRIPTION_CONFIG_KEY,
            description: 'Subscription plan pricing and payment QR configuration (Super Admin only)',
            valueJson: nextValue as unknown as Prisma.InputJsonValue,
            updatedById: req.auth!.userId,
          },
          update: {
            valueJson: nextValue as unknown as Prisma.InputJsonValue,
            updatedById: req.auth!.userId,
          },
        });

        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          action: 'SUBSCRIPTION_QR_UPDATED',
          resourceType: 'PlatformSetting',
          resourceId: SUBSCRIPTION_CONFIG_KEY,
          ipAddress: req.clientIp,
          requestId: req.requestId,
        });
      });

      if (prevQrKey && prevQrKey !== storageKey) {
        await deletePrivateFile(prevQrKey).catch(() => {});
      }

      res.json({ hasQrCode: true });
    } catch (err) {
      next(err);
    }
  },
);
