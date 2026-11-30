import crypto from 'node:crypto';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import {
  PERMISSIONS,
  hasPermission,
  ticketCreateSchema,
  ticketMessageSchema,
} from '@viora/shared';
import { prisma } from '../../lib/prisma.js';
import { recordAuditEvent } from '../../lib/audit.js';
import { readPrivateFile, savePrivateFile } from '../../lib/storage.js';
import {
  authenticateSession,
  requireActiveBusiness,
  requireMfaVerified,
  requirePermission,
  verifyCsrf,
} from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';

export const ticketsRouter = Router();

const attachmentUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = [
      'image/png',
      'image/jpeg',
      'application/pdf',
      'text/plain',
      'text/csv',
    ];
    if (!allowed.includes(file.mimetype)) {
      cb(new AppError(400, 'INVALID_ATTACHMENT', 'Allowed types: PNG, JPEG, PDF, TXT, CSV'));
      return;
    }
    cb(null, true);
  },
});

ticketsRouter.use(authenticateSession, requireMfaVerified);

ticketsRouter.get(
  '/',
  requireActiveBusiness,
  requirePermission(PERMISSIONS.TICKETS_WRITE),
  async (req, res, next) => {
    try {
      const businessId = req.auth!.activeBusinessId!;
      const tickets = await prisma.supportTicket.findMany({
        where: { businessId },
        include: {
          _count: { select: { messages: true } },
          assignedAdmin: { select: { id: true, name: true } },
        },
        orderBy: { updatedAt: 'desc' },
      });
      res.json({ tickets });
    } catch (err) {
      next(err);
    }
  },
);

ticketsRouter.post(
  '/',
  verifyCsrf,
  requireActiveBusiness,
  requirePermission(PERMISSIONS.TICKETS_WRITE),
  async (req, res, next) => {
    try {
      const input = ticketCreateSchema.parse(req.body);
      const businessId = req.auth!.activeBusinessId!;
      const ticketNumber = `TKT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

      const ticket = await prisma.$transaction(async (tx) => {
        const created = await tx.supportTicket.create({
          data: {
            ticketNumber,
            businessId,
            createdByUserId: req.auth!.userId,
            subject: input.subject,
            description: input.description,
            category: input.category,
            priority: input.priority,
            status: 'OPEN',
            messages: {
              create: {
                senderUserId: req.auth!.userId,
                senderRole: req.auth!.platformRole,
                body: input.description,
              },
            },
          },
          include: { messages: true },
        });

        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          businessId,
          action: 'SUPPORT_TICKET_CREATED',
          resourceType: 'SupportTicket',
          resourceId: created.id,
          ipAddress: req.clientIp,
          requestId: req.requestId,
        });

        return created;
      });

      res.status(201).json({ ticket });
    } catch (err) {
      next(err);
    }
  },
);

ticketsRouter.get('/:id', requireActiveBusiness, async (req, res, next) => {
  try {
    const businessId = req.auth!.activeBusinessId!;
    const ticket = await prisma.supportTicket.findFirst({
      where: { id: String(req.params.id), businessId },
      include: {
        messages: {
          where: { isInternalNote: false },
          include: {
            sender: { select: { id: true, name: true, platformRole: true } },
            attachments: true,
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

ticketsRouter.post(
  '/:id/messages',
  verifyCsrf,
  requireActiveBusiness,
  requirePermission(PERMISSIONS.TICKETS_WRITE),
  async (req, res, next) => {
    try {
      const input = ticketMessageSchema.parse(req.body);
      const businessId = req.auth!.activeBusinessId!;
      const ticket = await prisma.supportTicket.findFirst({
        where: { id: String(req.params.id), businessId },
      });
      if (!ticket) throw new AppError(404, 'TICKET_NOT_FOUND', 'Ticket not found');

      const msg = await prisma.$transaction(async (tx) => {
        const created = await tx.ticketMessage.create({
          data: {
            ticketId: ticket.id,
            senderUserId: req.auth!.userId,
            senderRole: req.auth!.platformRole,
            body: input.body,
            isInternalNote: false,
          },
          include: {
            sender: { select: { id: true, name: true, platformRole: true } },
          },
        });
        if (ticket.status === 'RESOLVED') {
          await tx.supportTicket.update({
            where: { id: ticket.id },
            data: { status: 'OPEN' },
          });
        }
        return created;
      });

      res.status(201).json({ message: msg });
    } catch (err) {
      next(err);
    }
  },
);

ticketsRouter.post(
  '/:id/attachments',
  verifyCsrf,
  requireActiveBusiness,
  requirePermission(PERMISSIONS.TICKETS_WRITE),
  attachmentUpload.single('file'),
  async (req, res, next) => {
    try {
      if (!req.file) throw new AppError(400, 'NO_FILE', 'Select a file to upload');
      const businessId = req.auth!.activeBusinessId!;
      const ticket = await prisma.supportTicket.findFirst({
        where: { id: String(req.params.id), businessId },
      });
      if (!ticket) throw new AppError(404, 'TICKET_NOT_FOUND', 'Ticket not found');

      const ext = path.extname(req.file.originalname) || '.bin';
      const storageKey = await savePrivateFile('attachments', ext, req.file.buffer);
      const attachment = await prisma.attachment.create({
        data: {
          businessId,
          ticketId: ticket.id,
          uploadedById: req.auth!.userId,
          originalName: req.file.originalname,
          mimeType: req.file.mimetype,
          sizeBytes: req.file.size,
          storageKey,
        },
      });
      res.status(201).json({ attachment });
    } catch (err) {
      next(err);
    }
  },
);

// Authorized Attachment Download (works for Business Owner/Staff AND Admin/SuperAdmin)
ticketsRouter.get('/attachments/:attachmentId/download', async (req, res, next) => {
  try {
    const attachment = await prisma.attachment.findUnique({
      where: { id: String(req.params.attachmentId) },
    });
    if (!attachment) throw new AppError(404, 'ATTACHMENT_NOT_FOUND', 'Attachment not found');

    const isPlatformStaff =
      req.auth!.platformRole === 'ADMIN' || req.auth!.platformRole === 'SUPER_ADMIN';
    if (!isPlatformStaff) {
      if (
        !req.auth!.activeBusinessId ||
        req.auth!.activeBusinessStatus !== 'ACTIVE' ||
        attachment.businessId !== req.auth!.activeBusinessId ||
        !hasPermission(req.auth!.permissions, PERMISSIONS.TICKETS_WRITE)
      ) {
        throw new AppError(403, 'FORBIDDEN', 'Unauthorized attachment download');
      }
    }

    const buf = await readPrivateFile(attachment.storageKey);
    res.setHeader('Content-Type', attachment.mimeType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${attachment.originalName.replace(/[^a-zA-Z0-9._-]/g, '_')}"`,
    );
    res.send(buf);
  } catch (err) {
    next(err);
  }
});
