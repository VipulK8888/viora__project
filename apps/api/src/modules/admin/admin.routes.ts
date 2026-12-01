import { Router } from 'express';
import { z } from 'zod';
import {
  PERMISSIONS,
  accessRequestCreateSchema,
  announcementCreateSchema,
  subscriptionPaymentReviewSchema,
  ticketMessageSchema,
} from '@viora/shared';
import { prisma } from '../../lib/prisma.js';
import { recordAuditEvent } from '../../lib/audit.js';
import { randomToken, sha256 } from '../../lib/crypto.js';
import { enqueueOutboxJob, executeOutboxJob, processPendingOutboxJobs } from '../../lib/outbox.js';
import { parseOptionalDate } from '../../lib/query.js';
import {
  authenticateSession,
  requirePermission,
  requirePortal,
  verifyCsrf,
} from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { env, shouldExposeOutboxPreviewToken } from '../../config/env.js';

export const adminRouter = Router();

adminRouter.use(authenticateSession, requirePortal(['ADMIN', 'SUPER_ADMIN']));

adminRouter.get('/dashboard', requirePermission(PERMISSIONS.ADMIN_DASHBOARD), async (_req, res, next) => {
  try {
    const [
      activeBusinesses,
      suspendedBusinesses,
      activeUsers,
      pendingUsers,
      openTickets,
      escalatedTickets,
      pendingSubscriptions,
      pendingApprovals,
      recentAudits,
    ] = await Promise.all([
      prisma.business.count({ where: { status: 'ACTIVE' } }),
      prisma.business.count({ where: { status: 'SUSPENDED' } }),
      prisma.user.count({ where: { status: 'ACTIVE', platformRole: 'USER' } }),
      prisma.user.count({ where: { status: 'PENDING_VERIFICATION', platformRole: 'USER' } }),
      prisma.supportTicket.count({ where: { status: { in: ['OPEN', 'IN_PROGRESS'] } } }),
      prisma.supportTicket.count({ where: { status: 'ESCALATED' } }),
      prisma.subscriptionPayment.count({ where: { status: 'PENDING' } }),
      prisma.accessRequest.count({ where: { status: 'PENDING' } }),
      prisma.auditEvent.findMany({
        where: { actorRole: 'ADMIN' },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);

    res.json({
      kpis: {
        activeBusinesses,
        suspendedBusinesses,
        activeUsers,
        pendingUsers,
        openTickets,
        escalatedTickets,
        pendingSubscriptions,
        pendingApprovals,
      },
      recentAudits,
    });
  } catch (err) {
    next(err);
  }
});

// Business Metadata Directory (strictly excludes routine tenant financial figures)
adminRouter.get('/businesses', requirePermission(PERMISSIONS.ADMIN_BUSINESSES_READ), async (req, res, next) => {
  try {
    const q = String(req.query.q ?? '').trim();
    const status = String(req.query.status ?? '').toUpperCase();

    const businesses = await prisma.business.findMany({
      where: {
        ...(status === 'ACTIVE' || status === 'SUSPENDED' || status === 'CLOSED'
          ? { status }
          : {}),
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: 'insensitive' } },
                { slug: { contains: q, mode: 'insensitive' } },
                { owner: { email: { contains: q, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      include: {
        owner: { select: { id: true, name: true, email: true, status: true } },
        settings: { select: { gstEnabled: true, state: true, city: true, invoicePrefix: true } },
        _count: { select: { memberships: true, tickets: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });

    res.json({ businesses });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/businesses/:id', requirePermission(PERMISSIONS.ADMIN_BUSINESSES_READ), async (req, res, next) => {
  try {
    const businessId = String(req.params.id);
    const business = await prisma.business.findUnique({
      where: { id: businessId },
      include: {
        owner: { select: { id: true, name: true, email: true, status: true, lastLoginAt: true } },
        settings: {
          select: {
            gstEnabled: true,
            gstin: true,
            state: true,
            city: true,
            invoicePrefix: true,
            invoiceTemplate: true,
          },
        },
        memberships: {
          include: {
            user: { select: { id: true, name: true, email: true, status: true, lastLoginAt: true } },
            role: { select: { code: true, name: true } },
          },
        },
        tickets: {
          orderBy: { createdAt: 'desc' },
          take: 10,
          select: { id: true, ticketNumber: true, subject: true, status: true, priority: true, createdAt: true },
        },
      },
    });
    if (!business) throw new AppError(404, 'BUSINESS_NOT_FOUND', 'Business not found');

    const activeAccess = await prisma.accessRequest.findFirst({
      where: {
        businessId,
        type: 'SENSITIVE_SUPPORT_ACCESS',
        status: 'APPROVED',
        requestedByAdminId: req.auth!.userId,
        expiresAt: { gt: new Date() },
      },
      orderBy: { decidedAt: 'desc' },
    });

    res.json({
      business,
      hasApprovedSupportAccess: Boolean(activeAccess),
      supportAccessExpiresAt: activeAccess?.expiresAt ?? null,
    });
  } catch (err) {
    next(err);
  }
});

// Time-Limited Approved Exceptional Support Diagnostic View (only after Super Admin approval)
adminRouter.get(
  '/businesses/:id/diagnostic-context',
  requirePermission(PERMISSIONS.ADMIN_BUSINESSES_READ),
  async (req, res, next) => {
    try {
      const businessId = String(req.params.id);
      const grant = await prisma.accessRequest.findFirst({
        where: {
          businessId,
          type: 'SENSITIVE_SUPPORT_ACCESS',
          status: 'APPROVED',
          expiresAt: { gt: new Date() },
          ...(req.auth!.platformRole === 'ADMIN' ? { requestedByAdminId: req.auth!.userId } : {}),
        },
        orderBy: { decidedAt: 'desc' },
      });

      if (!grant) {
        throw new AppError(
          403,
          'EXCEPTIONAL_ACCESS_REQUIRED',
          'Approved, unexpired exceptional support access is required to inspect tenant diagnostic records.',
        );
      }

      const [recentInvoices, recentAudits] = await Promise.all([
        prisma.invoice.findMany({
          where: { businessId },
          orderBy: { createdAt: 'desc' },
          take: 15,
          select: {
            id: true,
            invoiceNumber: true,
            status: true,
            paymentStatus: true,
            issueDate: true,
            grandTotal: true,
            balanceDue: true,
          },
        }),
        prisma.auditEvent.findMany({
          where: { businessId, actorRole: { not: 'SUPER_ADMIN' } },
          orderBy: { createdAt: 'desc' },
          take: 20,
        }),
      ]);

      await recordAuditEvent(prisma, {
        actorUserId: req.auth!.userId,
        actorEmail: req.auth!.email,
        actorRole: req.auth!.platformRole,
        businessId,
        action: 'ADMIN_EXCEPTIONAL_ACCESS_VIEW',
        resourceType: 'AccessRequest',
        resourceId: grant.id,
        ipAddress: req.clientIp,
        requestId: req.requestId,
      });

      res.json({
        accessGrantId: grant.id,
        expiresAt: grant.expiresAt,
        recentInvoices,
        recentAudits,
      });
    } catch (err) {
      next(err);
    }
  },
);

// Initiate User Password Reset Link (never exposes password)
adminRouter.post(
  '/users/:id/send-reset',
  verifyCsrf,
  requirePermission(PERMISSIONS.ADMIN_USER_RESET),
  async (req, res, next) => {
    try {
      const user = await prisma.user.findUnique({ where: { id: String(req.params.id) } });
      if (!user || user.platformRole !== 'USER') {
        throw new AppError(404, 'USER_NOT_FOUND', 'Business user not found');
      }

      const resetToken = randomToken(24);
      await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: user.id },
          data: {
            resetTokenHash: sha256(resetToken),
            resetExpiresAt: new Date(Date.now() + 60 * 60 * 1000),
          },
        });
        await enqueueOutboxJob(tx, 'PASSWORD_RESET', {
          to: user.email,
          subject: 'Viora Bills Support — Password Reset Link',
          text: `A Viora Support Admin initiated a password reset for your account: ${env.APP_ORIGIN}/reset-password?token=${resetToken}`,
        });
        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          action: 'ADMIN_INITIATED_PASSWORD_RESET',
          resourceType: 'User',
          resourceId: user.id,
          ipAddress: req.clientIp,
          requestId: req.requestId,
        });
      });

      await processPendingOutboxJobs(5);
      res.json({
        message: `Password reset link queued for ${user.email}`,
        ...(shouldExposeOutboxPreviewToken() ? { devResetToken: resetToken } : {}),
      });
    } catch (err) {
      next(err);
    }
  },
);

// Support Tickets Triage
adminRouter.get('/tickets', requirePermission(PERMISSIONS.ADMIN_TICKETS_MANAGE), async (req, res, next) => {
  try {
    const status = String(req.query.status ?? '').toUpperCase();
    const priority = String(req.query.priority ?? '').toUpperCase();
    const tickets = await prisma.supportTicket.findMany({
      where: {
        ...(status && ['OPEN', 'IN_PROGRESS', 'ESCALATED', 'RESOLVED', 'CLOSED'].includes(status)
          ? { status: status as 'OPEN' | 'IN_PROGRESS' | 'ESCALATED' | 'RESOLVED' | 'CLOSED' }
          : {}),
        ...(priority && ['LOW', 'MEDIUM', 'HIGH', 'URGENT'].includes(priority)
          ? { priority: priority as 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT' }
          : {}),
      },
      include: {
        business: { select: { id: true, name: true, status: true } },
        createdBy: { select: { id: true, name: true, email: true } },
        assignedAdmin: { select: { id: true, name: true, email: true } },
        _count: { select: { messages: true } },
      },
      orderBy: [{ priority: 'desc' }, { updatedAt: 'desc' }],
    });
    res.json({ tickets });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/tickets/:id', requirePermission(PERMISSIONS.ADMIN_TICKETS_MANAGE), async (req, res, next) => {
  try {
    const ticket = await prisma.supportTicket.findUnique({
      where: { id: String(req.params.id) },
      include: {
        business: { select: { id: true, name: true, status: true } },
        createdBy: { select: { id: true, name: true, email: true } },
        assignedAdmin: { select: { id: true, name: true, email: true } },
        messages: {
          include: {
            sender: { select: { id: true, name: true, platformRole: true } },
          },
          orderBy: { createdAt: 'asc' },
        },
        attachments: true,
      },
    });
    if (!ticket) throw new AppError(404, 'TICKET_NOT_FOUND', 'Ticket not found');
    res.json({ ticket });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/tickets/:id', verifyCsrf, requirePermission(PERMISSIONS.ADMIN_TICKETS_MANAGE), async (req, res, next) => {
  try {
    const body = z
      .object({
        assignToMe: z.boolean().optional(),
        status: z.enum(['OPEN', 'IN_PROGRESS', 'ESCALATED', 'RESOLVED', 'CLOSED']).optional(),
        priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
        escalatedReason: z.string().trim().max(500).optional(),
      })
      .parse(req.body);

    const existing = await prisma.supportTicket.findUnique({ where: { id: String(req.params.id) } });
    if (!existing) throw new AppError(404, 'TICKET_NOT_FOUND', 'Ticket not found');

    const updated = await prisma.$transaction(async (tx) => {
      const t = await tx.supportTicket.update({
        where: { id: existing.id },
        data: {
          ...(body.assignToMe ? { assignedAdminId: req.auth!.userId } : {}),
          ...(body.status ? { status: body.status } : {}),
          ...(body.priority ? { priority: body.priority } : {}),
          ...(body.escalatedReason !== undefined ? { escalatedReason: body.escalatedReason } : {}),
        },
      });
      await recordAuditEvent(tx, {
        actorUserId: req.auth!.userId,
        actorEmail: req.auth!.email,
        actorRole: req.auth!.platformRole,
        businessId: existing.businessId,
        action: 'TICKET_UPDATED_BY_ADMIN',
        resourceType: 'SupportTicket',
        resourceId: t.id,
        ipAddress: req.clientIp,
        requestId: req.requestId,
        metadata: body,
      });
      return t;
    });

    res.json({ ticket: updated });
  } catch (err) {
    next(err);
  }
});

adminRouter.post(
  '/tickets/:id/reply',
  verifyCsrf,
  requirePermission(PERMISSIONS.ADMIN_TICKETS_MANAGE),
  async (req, res, next) => {
    try {
      const input = ticketMessageSchema.parse(req.body);
      const ticket = await prisma.supportTicket.findUnique({ where: { id: String(req.params.id) } });
      if (!ticket) throw new AppError(404, 'TICKET_NOT_FOUND', 'Ticket not found');

      const message = await prisma.$transaction(async (tx) => {
        const msg = await tx.ticketMessage.create({
          data: {
            ticketId: ticket.id,
            senderUserId: req.auth!.userId,
            senderRole: req.auth!.platformRole,
            body: input.body,
            isInternalNote: input.isInternalNote,
          },
        });

        if (ticket.status === 'OPEN') {
          await tx.supportTicket.update({
            where: { id: ticket.id },
            data: { status: 'IN_PROGRESS', assignedAdminId: ticket.assignedAdminId ?? req.auth!.userId },
          });
        }

        if (!input.isInternalNote) {
          await tx.notification.create({
            data: {
              userId: ticket.createdByUserId,
              businessId: ticket.businessId,
              type: 'SUPPORT_REPLY',
              title: `Reply on ${ticket.ticketNumber}`,
              message: input.body.slice(0, 140),
              linkUrl: `/app/support`,
            },
          });
        }

        return msg;
      });

      res.status(201).json({ message });
    } catch (err) {
      next(err);
    }
  },
);

// Request Suspension / Reactivation / Exceptional Support Access (requires Super Admin decision!)
adminRouter.get('/access-requests', requirePermission(PERMISSIONS.ADMIN_BUSINESSES_READ), async (req, res, next) => {
  try {
    const requests = await prisma.accessRequest.findMany({
      where:
        req.auth!.platformRole === 'SUPER_ADMIN'
          ? {}
          : { requestedByAdminId: req.auth!.userId },
      include: {
        business: { select: { id: true, name: true, status: true } },
        decidedBySuperAdmin: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    res.json({ requests });
  } catch (err) {
    next(err);
  }
});

adminRouter.post(
  '/access-requests',
  verifyCsrf,
  requirePermission(PERMISSIONS.ADMIN_SUSPENSION_REQUEST),
  async (req, res, next) => {
    try {
      const input = accessRequestCreateSchema.parse(req.body);
      const business = await prisma.business.findUnique({ where: { id: input.businessId } });
      if (!business) throw new AppError(404, 'BUSINESS_NOT_FOUND', 'Business not found');

      const request = await prisma.$transaction(async (tx) => {
        const created = await tx.accessRequest.create({
          data: {
            type: input.type,
            businessId: business.id,
            requestedByAdminId: req.auth!.userId,
            reason: input.reason,
            durationMinutes:
              input.type === 'SENSITIVE_SUPPORT_ACCESS' ? input.durationMinutes ?? 60 : null,
          },
        });
        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          businessId: business.id,
          action: `ACCESS_REQUEST_${input.type}_SUBMITTED`,
          resourceType: 'AccessRequest',
          resourceId: created.id,
          ipAddress: req.clientIp,
          requestId: req.requestId,
          metadata: { reason: input.reason },
        });
        return created;
      });

      res.status(201).json({ request });
    } catch (err) {
      next(err);
    }
  },
);

// Outbox Jobs Monitor & Safe Retry
adminRouter.get('/outbox', requirePermission(PERMISSIONS.ADMIN_JOBS_RETRY), async (req, res, next) => {
  try {
    const status = String(req.query.status ?? '').toUpperCase();
    const jobs = await prisma.outboxJob.findMany({
      where:
        status && ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'].includes(status)
          ? { status: status as 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED' }
          : {},
      orderBy: { createdAt: 'desc' },
      take: 80,
    });
    res.json({ jobs });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/outbox/:id/retry', verifyCsrf, requirePermission(PERMISSIONS.ADMIN_JOBS_RETRY), async (req, res, next) => {
  try {
    const job = await prisma.outboxJob.findUnique({ where: { id: String(req.params.id) } });
    if (!job) throw new AppError(404, 'JOB_NOT_FOUND', 'Outbox job not found');
    if (job.status === 'COMPLETED') {
      res.json({ message: 'Job already completed', job });
      return;
    }
    if (job.status === 'PROCESSING') {
      throw new AppError(409, 'JOB_IN_PROGRESS', 'Outbox job is currently being processed');
    }

    await executeOutboxJob(job.id);
    await recordAuditEvent(prisma, {
      actorUserId: req.auth!.userId,
      actorEmail: req.auth!.email,
      actorRole: req.auth!.platformRole,
      action: 'OUTBOX_JOB_RETRIED',
      resourceType: 'OutboxJob',
      resourceId: job.id,
      ipAddress: req.clientIp,
      requestId: req.requestId,
    });

    const refreshed = await prisma.outboxJob.findUnique({ where: { id: job.id } });
    res.json({ job: refreshed });
  } catch (err) {
    next(err);
  }
});

// Scoped Announcements
adminRouter.get('/announcements', requirePermission(PERMISSIONS.ADMIN_ANNOUNCEMENTS_MANAGE), async (_req, res, next) => {
  try {
    const announcements = await prisma.announcement.findMany({
      include: {
        createdBy: { select: { id: true, name: true } },
        targetBusiness: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ announcements });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/announcements', verifyCsrf, requirePermission(PERMISSIONS.ADMIN_ANNOUNCEMENTS_MANAGE), async (req, res, next) => {
  try {
    const input = announcementCreateSchema.parse(req.body);
    if (input.targetScope === 'BUSINESS' && !input.targetBusinessId) {
      throw new AppError(400, 'MISSING_TARGET_BUSINESS', 'Select a target business for business-scoped announcements');
    }
    const expiresAt = parseOptionalDate(input.expiresAt, 'expiresAt') ?? null;
    const created = await prisma.announcement.create({
      data: {
        title: input.title,
        body: input.body,
        severity: input.severity,
        targetScope: input.targetScope,
        targetBusinessId: input.targetScope === 'BUSINESS' ? input.targetBusinessId ?? null : null,
        expiresAt,
        createdById: req.auth!.userId,
      },
    });
    await recordAuditEvent(prisma, {
      actorUserId: req.auth!.userId,
      actorEmail: req.auth!.email,
      actorRole: req.auth!.platformRole,
      action: 'ANNOUNCEMENT_PUBLISHED',
      resourceType: 'Announcement',
      resourceId: created.id,
      ipAddress: req.clientIp,
      requestId: req.requestId,
    });
    res.status(201).json({ announcement: created });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/announcements/:id', verifyCsrf, requirePermission(PERMISSIONS.ADMIN_ANNOUNCEMENTS_MANAGE), async (req, res, next) => {
  try {
    const { isActive } = z.object({ isActive: z.boolean() }).parse(req.body);
    const updated = await prisma.announcement.update({
      where: { id: String(req.params.id) },
      data: { isActive },
    });
    res.json({ announcement: updated });
  } catch (err) {
    next(err);
  }
});

// Admin Scoped Audit Trail (never exposes Super Admin logins or actions)
adminRouter.get('/audit', requirePermission(PERMISSIONS.ADMIN_AUDIT_READ), async (_req, res, next) => {
  try {
    const events = await prisma.auditEvent.findMany({
      where: { actorRole: 'ADMIN' },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json({ events });
  } catch (err) {
    next(err);
  }
});

// Admin Subscription Payment Verification (Check if payment received or not; cannot change price/QR)
adminRouter.get(
  '/subscriptions',
  requirePermission(PERMISSIONS.ADMIN_SUBSCRIPTIONS_VERIFY),
  async (req, res, next) => {
    try {
      const statusParam = String(req.query.status ?? '').toUpperCase();
      const where =
        statusParam && ['PENDING', 'VERIFIED', 'REJECTED'].includes(statusParam)
          ? { status: statusParam as 'PENDING' | 'VERIFIED' | 'REJECTED' }
          : {};

      const payments = await prisma.subscriptionPayment.findMany({
        where,
        include: {
          business: {
            select: {
              id: true,
              name: true,
              subscriptionPlan: true,
              subscriptionExpiresAt: true,
              owner: { select: { name: true, email: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });

      res.json({
        payments: payments.map((p) => ({
          ...p,
          amount: p.amount.toFixed(2),
        })),
      });
    } catch (err) {
      next(err);
    }
  },
);

adminRouter.post(
  '/subscriptions/:id/review',
  verifyCsrf,
  requirePermission(PERMISSIONS.ADMIN_SUBSCRIPTIONS_VERIFY),
  async (req, res, next) => {
    try {
      const input = subscriptionPaymentReviewSchema.parse(req.body);
      const paymentId = String(req.params.id);

      const result = await prisma.$transaction(async (tx) => {
        const payment = await tx.subscriptionPayment.findUnique({
          where: { id: paymentId },
          include: { business: true },
        });
        if (!payment) {
          throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Subscription payment request not found');
        }
        if (payment.status !== 'PENDING') {
          throw new AppError(409, 'ALREADY_REVIEWED', 'Subscription payment has already been reviewed');
        }

        const now = new Date();
        const updatedPayment = await tx.subscriptionPayment.update({
          where: { id: payment.id },
          data: {
            status: input.decision,
            reviewedByAdminId: req.auth!.userId,
            reviewedAt: now,
            reviewNote: input.reviewNote,
          },
        });

        let updatedBusiness = payment.business;
        if (input.decision === 'VERIFIED') {
          const baseDate =
            payment.business.subscriptionExpiresAt && payment.business.subscriptionExpiresAt > now
              ? payment.business.subscriptionExpiresAt
              : now;
          const nextExpiry = new Date(
            baseDate.getTime() + payment.durationDays * 24 * 60 * 60 * 1000,
          );
          updatedBusiness = await tx.business.update({
            where: { id: payment.businessId },
            data: {
              subscriptionPlan: 'PAID',
              subscriptionExpiresAt: nextExpiry,
            },
          });
        }

        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          businessId: payment.businessId,
          action:
            input.decision === 'VERIFIED'
              ? 'SUBSCRIPTION_PAYMENT_VERIFIED'
              : 'SUBSCRIPTION_PAYMENT_REJECTED',
          resourceType: 'SubscriptionPayment',
          resourceId: payment.id,
          ipAddress: req.clientIp,
          requestId: req.requestId,
          metadata: {
            utrReference: payment.utrReference,
            amount: payment.amount.toFixed(2),
            reviewNote: input.reviewNote,
          },
        });

        return { updatedPayment, updatedBusiness };
      });

      res.json({
        payment: {
          ...result.updatedPayment,
          amount: result.updatedPayment.amount.toFixed(2),
        },
        business: {
          id: result.updatedBusiness.id,
          subscriptionPlan: result.updatedBusiness.subscriptionPlan,
          subscriptionExpiresAt: result.updatedBusiness.subscriptionExpiresAt,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);
