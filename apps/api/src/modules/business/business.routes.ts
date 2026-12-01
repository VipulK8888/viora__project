import crypto from 'node:crypto';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  PERMISSIONS,
  businessSettingsUpdateSchema,
  getStateByCode,
  onboardingBusinessSchema,
  privacyRequestSchema,
  staffInviteSchema,
  subscriptionPaymentSubmitSchema,
} from '@viora/shared';
import { env, shouldExposeOutboxPreviewToken } from '../../config/env.js';
import { prisma } from '../../lib/prisma.js';
import { ensureBaseRolesAndSettings } from '../../lib/bootstrap.js';
import { recordAuditEvent } from '../../lib/audit.js';
import { randomToken, sha256 } from '../../lib/crypto.js';
import { enqueueOutboxJob, processPendingOutboxJobs } from '../../lib/outbox.js';
import {
  contentTypeFromStorageKey,
  deletePrivateFile,
  detectImageExtension,
  readPrivateFile,
  savePrivateFile,
} from '../../lib/storage.js';
import {
  getBusinessSubscriptionStatus,
  getSubscriptionConfig,
} from '../../lib/subscription.js';
import {
  authenticateSession,
  requireActiveBusiness,
  requireMfaVerified,
  requirePermission,
  verifyCsrf,
} from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';

export const businessRouter = Router();

const ALLOWED_IMAGE_MIMES = new Set([
  'image/png',
  'image/x-png',
  'image/jpeg',
  'image/jpg',
  'image/pjpeg',
  'image/webp',
  'application/octet-stream',
]);

const logoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 4 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const mime = (file.mimetype || '').toLowerCase();
    const ext = path.extname(file.originalname || '').toLowerCase();
    const extOk = ['.png', '.jpg', '.jpeg', '.webp'].includes(ext);
    if (!ALLOWED_IMAGE_MIMES.has(mime) && !extOk) {
      cb(new AppError(400, 'INVALID_FILE_TYPE', 'Logo must be PNG, JPEG, or WebP'));
      return;
    }
    cb(null, true);
  },
});

// Onboarding: Create first or additional business workspace
businessRouter.post('/onboarding', authenticateSession, verifyCsrf, requireMfaVerified, async (req, res, next) => {
  try {
    await ensureBaseRolesAndSettings();
    const input = onboardingBusinessSchema.parse(req.body);
    const state = getStateByCode(input.stateCode);
    if (!state) {
      throw new AppError(400, 'INVALID_STATE', 'Select a valid Indian state code');
    }

    const ownerRole = await prisma.role.findUnique({ where: { code: 'OWNER' } });
    if (!ownerRole) {
      throw new AppError(500, 'SEED_MISSING', 'System roles are not seeded yet');
    }

    const slugBase = input.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 40);
    const slug = `${slugBase || 'business'}-${crypto.randomUUID().slice(0, 6)}`;

    const business = await prisma.$transaction(async (tx) => {
      const created = await tx.business.create({
        data: {
          name: input.name,
          legalName: input.legalName || input.name,
          slug,
          ownerId: req.auth!.userId,
          status: 'ACTIVE',
        },
      });

      await tx.businessSettings.create({
        data: {
          businessId: created.id,
          gstEnabled: input.gstEnabled,
          gstin: input.gstin || null,
          phone: input.phone || null,
          email: input.email || null,
          addressLine1: input.addressLine1 || null,
          city: input.city || null,
          state: state.name,
          stateCode: state.code,
          pincode: input.pincode || null,
          invoicePrefix: input.invoicePrefix,
          defaultTerms: 'Thank you for your business. Payment due within 15 days.',
        },
      });

      await tx.businessMembership.create({
        data: {
          userId: req.auth!.userId,
          businessId: created.id,
          roleId: ownerRole.id,
          status: 'ACTIVE',
        },
      });

      await tx.taxRate.createMany({
        data: [
          { businessId: created.id, name: 'GST 0%', rate: 0, isDefault: false },
          { businessId: created.id, name: 'GST 5%', rate: 5, isDefault: false },
          { businessId: created.id, name: 'GST 12%', rate: 12, isDefault: false },
          { businessId: created.id, name: 'GST 18%', rate: 18, isDefault: true },
          { businessId: created.id, name: 'GST 28%', rate: 28, isDefault: false },
        ],
      });

      await tx.session.update({
        where: { id: req.auth!.sessionId },
        data: { activeBusinessId: created.id },
      });

      await recordAuditEvent(tx, {
        actorUserId: req.auth!.userId,
        actorEmail: req.auth!.email,
        actorRole: req.auth!.platformRole,
        businessId: created.id,
        action: 'BUSINESS_CREATED',
        resourceType: 'Business',
        resourceId: created.id,
        ipAddress: req.clientIp,
        requestId: req.requestId,
      });

      return created;
    });

    res.status(201).json({ business });
  } catch (err) {
    next(err);
  }
});

businessRouter.get(
  '/settings',
  authenticateSession,
  requireActiveBusiness,
  requirePermission(PERMISSIONS.BUSINESS_VIEW),
  async (req, res, next) => {
    try {
      const business = await prisma.business.findUnique({
        where: { id: req.auth!.activeBusinessId! },
        include: { settings: true, taxRates: { where: { isArchived: false } } },
      });
      if (!business) throw new AppError(404, 'BUSINESS_NOT_FOUND', 'Business not found');
      res.json({ business });
    } catch (err) {
      next(err);
    }
  },
);

businessRouter.put(
  '/settings',
  authenticateSession,
  verifyCsrf,
  requireActiveBusiness,
  requirePermission(PERMISSIONS.BUSINESS_MANAGE),
  async (req, res, next) => {
    try {
      const input = businessSettingsUpdateSchema.parse(req.body);
      const businessId = req.auth!.activeBusinessId!;
      const state = input.stateCode ? getStateByCode(input.stateCode) : undefined;
      if (input.stateCode && !state) {
        throw new AppError(400, 'INVALID_STATE', 'Invalid state code');
      }

      const updated = await prisma.$transaction(async (tx) => {
        if (input.name || input.legalName !== undefined) {
          await tx.business.update({
            where: { id: businessId },
            data: {
              ...(input.name ? { name: input.name } : {}),
              ...(input.legalName !== undefined ? { legalName: input.legalName } : {}),
            },
          });
        }

        const settings = await tx.businessSettings.update({
          where: { businessId },
          data: {
            ...(input.gstEnabled !== undefined ? { gstEnabled: input.gstEnabled } : {}),
            ...(input.gstin !== undefined ? { gstin: input.gstin || null } : {}),
            ...(input.pan !== undefined ? { pan: input.pan || null } : {}),
            ...(input.phone !== undefined ? { phone: input.phone || null } : {}),
            ...(input.email !== undefined ? { email: input.email || null } : {}),
            ...(input.website !== undefined ? { website: input.website || null } : {}),
            ...(input.addressLine1 !== undefined ? { addressLine1: input.addressLine1 || null } : {}),
            ...(input.addressLine2 !== undefined ? { addressLine2: input.addressLine2 || null } : {}),
            ...(input.city !== undefined ? { city: input.city || null } : {}),
            ...(state ? { state: state.name, stateCode: state.code } : {}),
            ...(input.pincode !== undefined ? { pincode: input.pincode || null } : {}),
            ...(input.bankName !== undefined ? { bankName: input.bankName || null } : {}),
            ...(input.bankAccountNumber !== undefined
              ? { bankAccountNumber: input.bankAccountNumber || null }
              : {}),
            ...(input.bankIfsc !== undefined ? { bankIfsc: input.bankIfsc || null } : {}),
            ...(input.bankBranch !== undefined ? { bankBranch: input.bankBranch || null } : {}),
            ...(input.upiId !== undefined ? { upiId: input.upiId || null } : {}),
            ...(input.invoicePrefix ? { invoicePrefix: input.invoicePrefix } : {}),
            ...(input.creditNotePrefix ? { creditNotePrefix: input.creditNotePrefix } : {}),
            ...(input.receiptPrefix ? { receiptPrefix: input.receiptPrefix } : {}),
            ...(input.financialYearRule ? { financialYearRule: input.financialYearRule } : {}),
            ...(input.defaultDueDays !== undefined ? { defaultDueDays: input.defaultDueDays } : {}),
            ...(input.defaultTaxRate !== undefined ? { defaultTaxRate: input.defaultTaxRate } : {}),
            ...(input.taxInclusiveDefault !== undefined
              ? { taxInclusiveDefault: input.taxInclusiveDefault }
              : {}),
            ...(input.roundOffEnabled !== undefined
              ? { roundOffEnabled: input.roundOffEnabled }
              : {}),
            ...(input.invoiceTemplate ? { invoiceTemplate: input.invoiceTemplate } : {}),
            ...(input.defaultTerms !== undefined ? { defaultTerms: input.defaultTerms || null } : {}),
            ...(input.defaultNotes !== undefined ? { defaultNotes: input.defaultNotes || null } : {}),
          },
        });

        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          businessId,
          action: 'BUSINESS_SETTINGS_UPDATED',
          resourceType: 'BusinessSettings',
          resourceId: settings.id,
          ipAddress: req.clientIp,
          requestId: req.requestId,
        });

        return settings;
      });

      res.json({ settings: updated });
    } catch (err) {
      next(err);
    }
  },
);

businessRouter.post(
  '/settings/logo',
  authenticateSession,
  verifyCsrf,
  requireActiveBusiness,
  requirePermission(PERMISSIONS.BUSINESS_MANAGE),
  logoUpload.single('logo'),
  async (req, res, next) => {
    try {
      if (!req.file) {
        throw new AppError(400, 'NO_FILE', 'Please select a PNG, JPEG, or WebP image');
      }
      const ext = detectImageExtension(req.file.buffer, req.file.mimetype);
      if (!ext) {
        throw new AppError(400, 'INVALID_FILE_TYPE', 'File signature does not match PNG, JPEG, or WebP');
      }
      const storageKey = await savePrivateFile('logos', ext, req.file.buffer, req.file.mimetype);
      const businessId = req.auth!.activeBusinessId!;

      const prevSettings = await prisma.businessSettings.findUnique({
        where: { businessId },
        select: { logoPath: true },
      });

      await prisma.$transaction(async (tx) => {
        await tx.businessSettings.update({
          where: { businessId },
          data: { logoPath: storageKey },
        });
        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          businessId,
          action: 'BUSINESS_LOGO_UPDATED',
          resourceType: 'BusinessSettings',
          ipAddress: req.clientIp,
          requestId: req.requestId,
        });
      });

      if (prevSettings?.logoPath && prevSettings.logoPath !== storageKey) {
        await deletePrivateFile(prevSettings.logoPath);
      }

      res.json({ message: 'Logo uploaded', logoPath: storageKey });
    } catch (err) {
      next(err);
    }
  },
);

businessRouter.get(
  '/settings/logo',
  authenticateSession,
  requireActiveBusiness,
  async (req, res, next) => {
    try {
      const settings = await prisma.businessSettings.findUnique({
        where: { businessId: req.auth!.activeBusinessId! },
      });
      if (!settings?.logoPath) {
        throw new AppError(404, 'NO_LOGO', 'Business logo not configured');
      }
      let buffer: Buffer;
      try {
        buffer = await readPrivateFile(settings.logoPath);
      } catch {
        throw new AppError(404, 'NO_LOGO', 'Business logo file is missing; please upload a new logo');
      }
      const ext = path.extname(settings.logoPath).toLowerCase();
      res.setHeader(
        'Content-Type',
        ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png',
      );
      res.setHeader('Cache-Control', 'no-store');
      res.send(buffer);
    } catch (err) {
      next(err);
    }
  },
);

businessRouter.delete(
  '/settings/logo',
  authenticateSession,
  verifyCsrf,
  requireActiveBusiness,
  requirePermission(PERMISSIONS.BUSINESS_MANAGE),
  async (req, res, next) => {
    try {
      const businessId = req.auth!.activeBusinessId!;
      const prevSettings = await prisma.businessSettings.findUnique({
        where: { businessId },
        select: { logoPath: true },
      });
      await prisma.$transaction(async (tx) => {
        await tx.businessSettings.update({
          where: { businessId },
          data: { logoPath: null },
        });
        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          businessId,
          action: 'BUSINESS_LOGO_REMOVED',
          resourceType: 'BusinessSettings',
          ipAddress: req.clientIp,
          requestId: req.requestId,
        });
      });
      if (prevSettings?.logoPath) {
        await deletePrivateFile(prevSettings.logoPath);
      }
      res.json({ message: 'Logo removed', logoPath: null });
    } catch (err) {
      next(err);
    }
  },
);

// Staff & Invitations (U15)
businessRouter.get(
  '/staff',
  authenticateSession,
  requireActiveBusiness,
  requirePermission(PERMISSIONS.STAFF_MANAGE),
  async (req, res, next) => {
    try {
      const businessId = req.auth!.activeBusinessId!;
      const [memberships, invitations] = await Promise.all([
        prisma.businessMembership.findMany({
          where: { businessId },
          include: {
            user: { select: { id: true, name: true, email: true, status: true, lastLoginAt: true } },
            role: { select: { id: true, code: true, name: true } },
          },
          orderBy: { createdAt: 'asc' },
        }),
        prisma.invitation.findMany({
          where: {
            businessId,
            targetType: 'BUSINESS_STAFF',
            acceptedAt: null,
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
          include: { role: { select: { code: true, name: true } } },
          orderBy: { createdAt: 'desc' },
        }),
      ]);
      res.json({ memberships, invitations });
    } catch (err) {
      next(err);
    }
  },
);

businessRouter.post(
  '/staff/invite',
  authenticateSession,
  verifyCsrf,
  requireActiveBusiness,
  requirePermission(PERMISSIONS.STAFF_MANAGE),
  async (req, res, next) => {
    try {
      const input = staffInviteSchema.parse(req.body);
      const businessId = req.auth!.activeBusinessId!;

      const role = await prisma.role.findUnique({ where: { code: input.roleCode } });
      if (!role || role.scope !== 'BUSINESS') {
        throw new AppError(400, 'INVALID_ROLE', 'Invalid staff role');
      }

      const existingMember = await prisma.businessMembership.findFirst({
        where: { businessId, status: 'ACTIVE', user: { email: input.email } },
      });
      if (existingMember) {
        throw new AppError(409, 'ALREADY_MEMBER', 'This user is already an active member of this workspace');
      }

      const rawToken = randomToken(24);
      const invitation = await prisma.$transaction(async (tx) => {
        await tx.invitation.updateMany({
          where: {
            businessId,
            email: input.email,
            targetType: 'BUSINESS_STAFF',
            acceptedAt: null,
            revokedAt: null,
          },
          data: { revokedAt: new Date() },
        });

        const created = await tx.invitation.create({
          data: {
            email: input.email,
            targetType: 'BUSINESS_STAFF',
            businessId,
            roleId: role.id,
            invitedById: req.auth!.userId,
            tokenHash: sha256(rawToken),
            expiresAt: new Date(Date.now() + 72 * 60 * 60 * 1000),
          },
        });

        await enqueueOutboxJob(tx, 'STAFF_INVITE', {
          to: input.email,
          subject: 'Invitation to join Viora Bills workspace',
          text: `You have been invited as ${role.name}. Accept here: ${env.APP_ORIGIN}/accept-invite?token=${rawToken}`,
        });

        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          businessId,
          action: 'STAFF_INVITED',
          resourceType: 'Invitation',
          resourceId: created.id,
          ipAddress: req.clientIp,
          requestId: req.requestId,
          metadata: { email: input.email, roleCode: input.roleCode },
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

businessRouter.patch(
  '/staff/:membershipId',
  authenticateSession,
  verifyCsrf,
  requireActiveBusiness,
  requirePermission(PERMISSIONS.STAFF_MANAGE),
  async (req, res, next) => {
    try {
      const membershipId = String(req.params.membershipId);
      const body = z
        .object({
          roleCode: z.enum(['MANAGER', 'BILLING_STAFF', 'ACCOUNTANT', 'VIEWER']).optional(),
          status: z.enum(['ACTIVE', 'REVOKED']).optional(),
        })
        .parse(req.body);

      const businessId = req.auth!.activeBusinessId!;
      const existing = await prisma.businessMembership.findFirst({
        where: { id: membershipId, businessId },
        include: { role: true },
      });
      if (!existing) throw new AppError(404, 'NOT_FOUND', 'Staff membership not found');
      if (existing.role.code === 'OWNER') {
        throw new AppError(400, 'CANNOT_MODIFY_OWNER', 'Business owner role cannot be revoked here');
      }

      let roleId = existing.roleId;
      if (body.roleCode) {
        const newRole = await prisma.role.findUnique({ where: { code: body.roleCode } });
        if (!newRole) throw new AppError(400, 'INVALID_ROLE', 'Invalid role');
        roleId = newRole.id;
      }

      const updated = await prisma.$transaction(async (tx) => {
        const m = await tx.businessMembership.update({
          where: { id: existing.id },
          data: {
            roleId,
            ...(body.status ? { status: body.status } : {}),
          },
          include: { user: { select: { id: true, name: true, email: true } }, role: true },
        });
        if (body.status === 'REVOKED') {
          await tx.session.updateMany({
            where: { userId: existing.userId, activeBusinessId: businessId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }
        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          businessId,
          action: 'STAFF_MEMBERSHIP_UPDATED',
          resourceType: 'BusinessMembership',
          resourceId: m.id,
          ipAddress: req.clientIp,
          requestId: req.requestId,
          metadata: body,
        });
        return m;
      });

      res.json({ membership: updated });
    } catch (err) {
      next(err);
    }
  },
);

// Notifications & Announcements
businessRouter.get('/notifications', authenticateSession, requireMfaVerified, async (req, res, next) => {
  try {
    const notifications = await prisma.notification.findMany({
      where: { userId: req.auth!.userId },
      orderBy: { createdAt: 'desc' },
      take: 40,
    });
    res.json({ notifications });
  } catch (err) {
    next(err);
  }
});

businessRouter.post('/notifications/:id/read', authenticateSession, verifyCsrf, requireMfaVerified, async (req, res, next) => {
  try {
    await prisma.notification.updateMany({
      where: { id: String(req.params.id), userId: req.auth!.userId },
      data: { readAt: new Date() },
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

businessRouter.post('/notifications/read-all', authenticateSession, verifyCsrf, requireMfaVerified, async (req, res, next) => {
  try {
    await prisma.notification.updateMany({
      where: { userId: req.auth!.userId, readAt: null },
      data: { readAt: new Date() },
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

businessRouter.get('/announcements', authenticateSession, requireMfaVerified, async (req, res, next) => {
  try {
    const now = new Date();
    const announcements = await prisma.announcement.findMany({
      where: {
        isActive: true,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        AND: [
          {
            OR: [
              { targetScope: 'ALL_USERS' },
              ...(req.auth!.activeBusinessId
                ? [{ targetScope: 'BUSINESS' as const, targetBusinessId: req.auth!.activeBusinessId }]
                : []),
              ...(req.auth!.platformRole !== 'USER' ? [{ targetScope: 'ADMINS' as const }] : []),
            ],
          },
        ],
      },
      orderBy: { publishedAt: 'desc' },
      take: 10,
    });
    res.json({ announcements });
  } catch (err) {
    next(err);
  }
});

// Privacy / Export Requests (U16)
businessRouter.get(
  '/privacy-requests',
  authenticateSession,
  requireActiveBusiness,
  requirePermission(PERMISSIONS.PRIVACY_REQUEST),
  async (req, res, next) => {
    try {
      const requests = await prisma.privacyRequest.findMany({
        where: { businessId: req.auth!.activeBusinessId! },
        orderBy: { createdAt: 'desc' },
      });
      res.json({ requests });
    } catch (err) {
      next(err);
    }
  },
);

businessRouter.post(
  '/privacy-requests',
  authenticateSession,
  verifyCsrf,
  requireActiveBusiness,
  requirePermission(PERMISSIONS.PRIVACY_REQUEST),
  async (req, res, next) => {
    try {
      const input = privacyRequestSchema.parse(req.body);
      const businessId = req.auth!.activeBusinessId!;
      const created = await prisma.$transaction(async (tx) => {
        const pr = await tx.privacyRequest.create({
          data: {
            businessId,
            requestedByUserId: req.auth!.userId,
            type: input.type,
            reason: input.reason,
          },
        });
        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          businessId,
          action: 'PRIVACY_REQUEST_CREATED',
          resourceType: 'PrivacyRequest',
          resourceId: pr.id,
          ipAddress: req.clientIp,
          requestId: req.requestId,
        });
        return pr;
      });
      res.status(201).json({ request: created });
    } catch (err) {
      next(err);
    }
  },
);

businessRouter.get(
  '/privacy-requests/:id/download',
  authenticateSession,
  requireActiveBusiness,
  requirePermission(PERMISSIONS.PRIVACY_REQUEST),
  async (req, res, next) => {
    try {
      const pr = await prisma.privacyRequest.findFirst({
        where: { id: String(req.params.id), businessId: req.auth!.activeBusinessId! },
      });
      if (!pr || !pr.exportStorageKey) {
        throw new AppError(404, 'EXPORT_NOT_READY', 'Export bundle is not ready yet');
      }
      const buffer = await readPrivateFile(pr.exportStorageKey);
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', `attachment; filename="viora-export-${pr.id.slice(0, 8)}.json"`);
      res.send(buffer);
    } catch (err) {
      next(err);
    }
  },
);

// Subscription status, Super Admin payment QR display, and UTR payment submission
businessRouter.get(
  '/subscription',
  authenticateSession,
  requireActiveBusiness,
  requirePermission(PERMISSIONS.BUSINESS_VIEW),
  async (req, res, next) => {
    try {
      const businessId = req.auth!.activeBusinessId!;
      const [status, config, payments] = await Promise.all([
        getBusinessSubscriptionStatus(businessId),
        getSubscriptionConfig(),
        prisma.subscriptionPayment.findMany({
          where: { businessId },
          orderBy: { createdAt: 'desc' },
          take: 20,
        }),
      ]);

      res.json({
        subscription: status,
        offer: {
          planName: config.planName,
          priceInr: config.priceInr,
          durationDays: config.durationDays,
          upiId: config.upiId,
          hasQrCode: Boolean(config.qrStorageKey),
        },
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

businessRouter.get(
  '/subscription/qr',
  authenticateSession,
  requireActiveBusiness,
  requirePermission(PERMISSIONS.BUSINESS_VIEW),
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

businessRouter.post(
  '/subscription/payments',
  authenticateSession,
  verifyCsrf,
  requireActiveBusiness,
  requirePermission(PERMISSIONS.BUSINESS_MANAGE),
  async (req, res, next) => {
    try {
      const input = subscriptionPaymentSubmitSchema.parse(req.body);
      const businessId = req.auth!.activeBusinessId!;

      const payment = await prisma.$transaction(async (tx) => {
        const config = await getSubscriptionConfig(tx);
        const created = await tx.subscriptionPayment.create({
          data: {
            businessId,
            submittedByUserId: req.auth!.userId,
            amount: config.priceInr,
            durationDays: config.durationDays,
            utrReference: input.utrReference,
            notes: input.notes ?? null,
            status: 'PENDING',
          },
        });

        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          businessId,
          action: 'SUBSCRIPTION_PAYMENT_SUBMITTED',
          resourceType: 'SubscriptionPayment',
          resourceId: created.id,
          ipAddress: req.clientIp,
          requestId: req.requestId,
          metadata: { amount: config.priceInr, utrReference: input.utrReference },
        });

        return created;
      });

      res.status(201).json({
        payment: {
          ...payment,
          amount: payment.amount.toFixed(2),
        },
      });
    } catch (err) {
      next(err);
    }
  },
);
