import nodemailer from 'nodemailer';
import type { Prisma, PrismaClient } from '@prisma/client';
import { env } from '../config/env.js';
import { logger } from './logger.js';
import { prisma } from './prisma.js';

type DbClient = PrismaClient | Prisma.TransactionClient;

export type OutboxJobType =
  | 'EMAIL_VERIFICATION'
  | 'PASSWORD_RESET'
  | 'STAFF_INVITE'
  | 'ADMIN_INVITE'
  | 'PAYMENT_REMINDER'
  | 'NOTIFICATION_EMAIL';

export async function enqueueOutboxJob(
  db: DbClient,
  jobType: OutboxJobType,
  payload: Record<string, unknown>,
  idempotencyKey?: string,
) {
  return db.outboxJob.create({
    data: {
      jobType,
      payloadJson: payload as Prisma.InputJsonValue,
      status: 'PENDING',
      idempotencyKey: idempotencyKey ?? null,
    },
  });
}

async function deliverMail(payload: {
  to: string;
  subject: string;
  text: string;
  html?: string;
}) {
  if (env.MAIL_DRIVER === 'smtp' && env.SMTP_HOST) {
    const transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: env.SMTP_USER
        ? { user: env.SMTP_USER, pass: env.SMTP_PASS }
        : undefined,
    });
    await transporter.sendMail({
      from: env.MAIL_FROM,
      to: payload.to,
      subject: payload.subject,
      text: payload.text,
      html: payload.html,
    });
    return;
  }

  logger.info(
    { mailTo: payload.to, mailSubject: payload.subject },
    'Outbox email recorded in local outbox preview mode',
  );
}

export async function executeOutboxJob(jobId: string): Promise<void> {
  const job = await prisma.outboxJob.findUnique({ where: { id: jobId } });
  if (!job || job.status === 'COMPLETED') {
    return;
  }

  await prisma.outboxJob.update({
    where: { id: job.id },
    data: { status: 'PROCESSING', attempts: { increment: 1 } },
  });

  try {
    const payload = job.payloadJson as Record<string, unknown>;
    if (payload.simulateFailure === true && job.attempts < 1) {
      throw new Error('Simulated delivery gateway timeout');
    }

    if (typeof payload.to === 'string' && typeof payload.subject === 'string') {
      await deliverMail({
        to: payload.to,
        subject: payload.subject,
        text: String(payload.text ?? ''),
        html: payload.html ? String(payload.html) : undefined,
      });
    }

    await prisma.outboxJob.update({
      where: { id: job.id },
      data: {
        status: 'COMPLETED',
        lastError: null,
        processedAt: new Date(),
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Outbox execution failed';
    await prisma.outboxJob.update({
      where: { id: job.id },
      data: {
        status: 'FAILED',
        lastError: message,
      },
    });
    throw err;
  }
}

export async function processPendingOutboxJobs(limit = 20): Promise<number> {
  const jobs = await prisma.outboxJob.findMany({
    where: {
      status: 'PENDING',
      scheduledAt: { lte: new Date() },
    },
    orderBy: { createdAt: 'asc' },
    take: limit,
  });

  let processed = 0;
  for (const job of jobs) {
    try {
      await executeOutboxJob(job.id);
      processed += 1;
    } catch (err) {
      logger.warn({ jobId: job.id, err }, 'Outbox job failed');
    }
  }
  return processed;
}
