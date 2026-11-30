import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import type { Prisma, PrismaClient } from '@prisma/client';
import { env } from '../config/env.js';
import { logger } from './logger.js';
import { prisma } from './prisma.js';

type DbClient = PrismaClient | Prisma.TransactionClient;

const DEFAULT_LEASE_MS = 60_000;
const DEFAULT_MAX_BATCH = 10;
const MAX_BATCH_CAP = 25;
const DEFAULT_EXECUTION_BUDGET_MS = 8_000;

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
      connectionTimeout: 5_000,
      greetingTimeout: 5_000,
      socketTimeout: 10_000,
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

function computeRetryDelayMs(attempts: number): number {
  const baseMs = 30_000;
  return baseMs * Math.pow(2, Math.max(0, attempts - 1));
}

export interface OutboxProcessOptions {
  workerId?: string;
  leaseMs?: number;
  maxDurationMs?: number;
  deliverFn?: (payload: { to: string; subject: string; text: string; html?: string }) => Promise<void>;
}

export async function renewOutboxLease(
  jobId: string,
  ownerToken: string,
  leaseMs = DEFAULT_LEASE_MS,
): Promise<boolean> {
  const safeLeaseMs = Math.max(100, Math.floor(leaseMs));
  const renewed = await prisma.$queryRaw<Array<{ id: string }>>`
    UPDATE outbox_jobs
    SET lease_expires_at = NOW() + (${safeLeaseMs} * INTERVAL '1 millisecond'),
        updated_at = NOW()
    WHERE id = ${jobId}
      AND status = 'PROCESSING'
      AND locked_by = ${ownerToken}
      AND processed_at IS NULL
    RETURNING id
  `;
  return renewed.length > 0;
}

async function runClaimedJob(
  job: {
    id: string;
    attempts: number;
    maxAttempts: number;
    payloadJson: Prisma.JsonValue;
  },
  ownerToken: string,
  deliverFn: (payload: { to: string; subject: string; text: string; html?: string }) => Promise<void> = deliverMail,
): Promise<boolean> {
  try {
    const payload = job.payloadJson as Record<string, unknown>;
    if (payload.simulateFailure === true && job.attempts <= 1) {
      throw new Error('Simulated delivery gateway timeout');
    }

    if (typeof payload.to === 'string' && typeof payload.subject === 'string') {
      await deliverFn({
        to: payload.to,
        subject: payload.subject,
        text: String(payload.text ?? ''),
        html: payload.html ? String(payload.html) : undefined,
      });
    }

    const updated = await prisma.outboxJob.updateMany({
      where: {
        id: job.id,
        status: 'PROCESSING',
        lockedBy: ownerToken,
        processedAt: null,
      },
      data: {
        status: 'COMPLETED',
        lastError: null,
        processedAt: new Date(),
        lockedBy: null,
        leaseExpiresAt: null,
      },
    });
    if (updated.count === 0) {
      logger.warn({ jobId: job.id, ownerToken }, 'Outbox job ownership lost before completion');
      return false;
    }
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Outbox execution failed';
    const canRetry = job.attempts < job.maxAttempts;
    await prisma.outboxJob.updateMany({
      where: {
        id: job.id,
        status: 'PROCESSING',
        lockedBy: ownerToken,
        processedAt: null,
      },
      data: canRetry
        ? {
            status: 'PENDING',
            lastError: message,
            scheduledAt: new Date(Date.now() + computeRetryDelayMs(job.attempts)),
            lockedBy: null,
            leaseExpiresAt: null,
          }
        : {
            status: 'FAILED',
            lastError: message,
            lockedBy: null,
            leaseExpiresAt: null,
          },
    });
    throw err;
  }
}

export async function executeOutboxJob(
  jobId: string,
  options: OutboxProcessOptions = {},
): Promise<void> {
  const ownerToken = options.workerId ?? crypto.randomUUID();
  const safeLeaseMs = Math.max(100, Math.floor(options.leaseMs ?? DEFAULT_LEASE_MS));

  // Atomic claim so concurrent calls cannot double-deliver the same job
  const claimed = await prisma.$queryRaw<Array<{ id: string }>>`
    UPDATE outbox_jobs
    SET status = 'PROCESSING',
        attempts = attempts + 1,
        locked_by = ${ownerToken},
        lease_expires_at = NOW() + (${safeLeaseMs} * INTERVAL '1 millisecond'),
        updated_at = NOW()
    WHERE id = ${jobId}
      AND processed_at IS NULL
      AND ((status = 'PENDING' AND attempts < max_attempts) OR status = 'FAILED')
    RETURNING id
  `;
  if (claimed.length === 0) {
    return;
  }

  const job = await prisma.outboxJob.findUnique({ where: { id: jobId } });
  if (!job) return;

  await runClaimedJob(job, ownerToken, options.deliverFn);
}

export async function processPendingOutboxJobs(
  limit = DEFAULT_MAX_BATCH,
  options: OutboxProcessOptions = {},
): Promise<number> {
  const safeLimit = Math.min(MAX_BATCH_CAP, Math.max(1, Math.floor(limit)));
  const ownerToken = options.workerId ?? crypto.randomUUID();
  const safeLeaseMs = Math.max(100, Math.floor(options.leaseMs ?? DEFAULT_LEASE_MS));
  const maxDurationMs = Math.max(100, Math.floor(options.maxDurationMs ?? DEFAULT_EXECUTION_BUDGET_MS));
  const startedAt = Date.now();

  // Fail permanently any abandoned PROCESSING jobs that already exhausted max_attempts
  await prisma.$executeRaw`
    UPDATE outbox_jobs
    SET status = 'FAILED',
        last_error = COALESCE(last_error, 'Worker lease expired after reaching max attempts'),
        locked_by = NULL,
        lease_expires_at = NULL,
        updated_at = NOW()
    WHERE processed_at IS NULL
      AND status = 'PROCESSING'
      AND (lease_expires_at < NOW() OR (lease_expires_at IS NULL AND updated_at < NOW() - INTERVAL '60 seconds'))
      AND attempts >= max_attempts
  `;

  // Atomically claim due PENDING jobs or expired-lease PROCESSING jobs with remaining attempts
  const claimedIds = await prisma.$queryRaw<Array<{ id: string }>>`
    UPDATE outbox_jobs
    SET status = 'PROCESSING',
        attempts = attempts + 1,
        locked_by = ${ownerToken},
        lease_expires_at = NOW() + (${safeLeaseMs} * INTERVAL '1 millisecond'),
        updated_at = NOW()
    WHERE id IN (
      SELECT id
      FROM outbox_jobs
      WHERE processed_at IS NULL
        AND attempts < max_attempts
        AND (
          (status = 'PENDING' AND scheduled_at <= NOW())
          OR (
            status = 'PROCESSING'
            AND (lease_expires_at < NOW() OR (lease_expires_at IS NULL AND updated_at < NOW() - INTERVAL '60 seconds'))
          )
        )
      ORDER BY created_at ASC
      LIMIT ${safeLimit}
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id
  `;

  if (claimedIds.length === 0) {
    return 0;
  }

  const jobs = await prisma.outboxJob.findMany({
    where: {
      id: { in: claimedIds.map((r) => r.id) },
      lockedBy: ownerToken,
    },
    orderBy: { createdAt: 'asc' },
  });

  let processed = 0;
  for (const [index, job] of jobs.entries()) {
    if (Date.now() - startedAt > maxDurationMs) {
      // Refund only claims still owned by this invocation; these jobs never started.
      await prisma.outboxJob.updateMany({
        where: {
          id: { in: jobs.slice(index).map((remaining) => remaining.id) },
          status: 'PROCESSING',
          lockedBy: ownerToken,
          processedAt: null,
        },
        data: {
          status: 'PENDING',
          attempts: { decrement: 1 },
          lockedBy: null,
          leaseExpiresAt: null,
        },
      });
      logger.warn({ ownerToken, processed, totalClaimed: jobs.length }, 'Outbox batch execution budget reached');
      break;
    }
    try {
      const completed = await runClaimedJob(job, ownerToken, options.deliverFn);
      if (completed) {
        processed += 1;
      }
    } catch (err) {
      logger.warn({ jobId: job.id, attempts: job.attempts, err }, 'Outbox job attempt failed');
    }
  }
  return processed;
}
