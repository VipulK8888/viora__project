import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { assertIsolatedTestDatabase } from './setup.js';
import { createApp } from '../src/app.js';
import { env, parseEnv, shouldExposeOutboxPreviewToken } from '../src/config/env.js';
import { ensureBaseRolesAndSettings } from '../src/lib/bootstrap.js';
import { prisma } from '../src/lib/prisma.js';
import { processPendingOutboxJobs, renewOutboxLease } from '../src/lib/outbox.js';
import { renderOrGetInvoicePdfBuffer } from '../src/modules/invoices/invoices.routes.js';
import {
  decryptSecret,
  generateCurrentTotpCode,
  hashPassword,
} from '../src/lib/crypto.js';

const app = createApp();

describe('Security, MFA, Outbox & Financial Regressions', () => {
  const uniqueSuffix = Date.now().toString(36);
  let testUserId: string;
  let testBusinessId: string;
  let testCustomerId: string;
  let testProductId: string;
  let testEmail: string;
  const testPassword = 'TestPassword#2026';

  beforeAll(async () => {
    assertIsolatedTestDatabase();
    await ensureBaseRolesAndSettings();

    testEmail = `sec-owner-${uniqueSuffix}@vioratest.local`;
    const passwordHash = await hashPassword(testPassword);

    const ownerRole = await prisma.role.findUnique({ where: { code: 'OWNER' } });
    if (!ownerRole) {
      throw new Error('Expected OWNER role from ensureBaseRolesAndSettings');
    }

    const user = await prisma.user.create({
      data: {
        name: 'Security Test Owner',
        email: testEmail,
        birthday: '1994-06-15',
        passwordHash,
        platformRole: 'USER',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
      },
    });
    testUserId = user.id;

    const biz = await prisma.business.create({
      data: {
        name: `SecBiz ${uniqueSuffix}`,
        slug: `sec-biz-${uniqueSuffix}`,
        owner: { connect: { id: user.id } },
        status: 'ACTIVE',
        settings: {
          create: {
            gstEnabled: true,
            stateCode: '27',
            state: 'Maharashtra',
            invoicePrefix: `SEC${uniqueSuffix.slice(-3).toUpperCase()}`,
          },
        },
        memberships: {
          create: {
            userId: user.id,
            roleId: ownerRole.id,
            status: 'ACTIVE',
          },
        },
      },
    });
    testBusinessId = biz.id;

    // Formula-injection test customer name
    const customer = await prisma.customer.create({
      data: {
        businessId: biz.id,
        name: '=CMD("calc")',
        stateCode: '27',
        state: 'Maharashtra',
      },
    });
    testCustomerId = customer.id;

    // Low-stock product to verify stock underflow protection
    const product = await prisma.product.create({
      data: {
        businessId: biz.id,
        name: 'Limited Widget',
        unit: 'Nos',
        price: 100,
        taxRate: 18,
        trackStock: true,
        stockQuantity: 2,
      },
    });
    testProductId = product.id;
  }, 20000);

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('rejects insecure production configuration and never exposes preview tokens in production', async () => {
    // Missing secrets
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
      }),
    ).toThrow(/SESSION_SECRET must be a non-placeholder secret in production/);

    // Development placeholder secrets
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
        SESSION_SECRET: 'viora-local-dev-session-secret-6738a22d',
        MFA_ENCRYPTION_KEY: 'viora-local-dev-mfa-encrypt-key-32b',
      }),
    ).toThrow(/non-placeholder secret/);

    // Email/password login without MFA prompt is allowed in production by default or when ENABLE_MFA=false
    const prodNoMfaEnv = parseEnv({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
      SESSION_SECRET: 'prod-session-secret-entropy-1234567890',
      MFA_ENCRYPTION_KEY: 'prod-mfa-encryption-entropy-1234567890',
      ENABLE_MFA: 'false',
    });
    expect(prodNoMfaEnv.ENABLE_MFA).toBe(false);

    // Insecure cookies in production
    expect(() =>
      parseEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
        SESSION_SECRET: 'prod-session-secret-entropy-1234567890',
        MFA_ENCRYPTION_KEY: 'prod-mfa-encryption-entropy-1234567890',
        COOKIE_SECURE: 'false',
      }),
    ).toThrow(/COOKIE_SECURE cannot be disabled in production/);

    // Valid production config forces ENABLE_DEMO_QUICKFILL=false and keeps ENABLE_MFA off unless explicitly enabled
    const prodEnv = parseEnv({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
      SESSION_SECRET: 'prod-session-secret-entropy-1234567890',
      MFA_ENCRYPTION_KEY: 'prod-mfa-encryption-entropy-1234567890',
      ENABLE_DEMO_QUICKFILL: 'true',
      MAIL_DRIVER: 'outbox',
    });

    expect(prodEnv.ENABLE_MFA).toBe(false);
    expect(prodEnv.COOKIE_SECURE).toBe(true);
    expect(prodEnv.ENABLE_DEMO_QUICKFILL).toBe(false);
    expect(
      parseEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
        SESSION_SECRET: 'prod-session-secret-entropy-1234567890',
        MFA_ENCRYPTION_KEY: 'prod-mfa-encryption-entropy-1234567890',
        ENABLE_MFA: 'true',
      }).ENABLE_MFA,
    ).toBe(true);
    expect(
      shouldExposeOutboxPreviewToken({
        NODE_ENV: 'production',
        MAIL_DRIVER: 'outbox',
        ENABLE_DEMO_QUICKFILL: true,
      }),
    ).toBe(false);

    // Public auth endpoints must not expose devVerifyToken / devResetToken when NODE_ENV=production
    const prevNodeEnv = env.NODE_ENV;
    const prevQuickfill = env.ENABLE_DEMO_QUICKFILL;
    (env as { NODE_ENV: 'development' | 'test' | 'production' }).NODE_ENV = 'production';
    (env as { ENABLE_DEMO_QUICKFILL: boolean }).ENABLE_DEMO_QUICKFILL = true;

    try {
      const regRes = await request(app)
        .post('/api/v1/auth/register')
        .send({
          name: 'Prod Reg User',
          email: `prod-reg-${uniqueSuffix}@example.com`,
          password: 'StrongPassword#2026',
          birthday: '1995-05-14',
        });
      expect(regRes.status).toBe(201);
      expect(regRes.body.devVerifyToken).toBeUndefined();

      const badForgotRes = await request(app)
        .post('/api/v1/auth/forgot-password')
        .send({
          email: testEmail,
          birthday: '1990-01-01',
          password: 'TempPassword#2026',
        });
      expect(badForgotRes.status).toBe(400);

      const forgotRes = await request(app)
        .post('/api/v1/auth/forgot-password')
        .send({
          email: testEmail,
          birthday: '1994-06-15',
          password: testPassword,
        });
      expect(forgotRes.status).toBe(200);
      expect(forgotRes.body.devResetToken).toBeUndefined();
    } finally {
      (env as { NODE_ENV: 'development' | 'test' | 'production' }).NODE_ENV = prevNodeEnv;
      (env as { ENABLE_DEMO_QUICKFILL: boolean }).ENABLE_DEMO_QUICKFILL = prevQuickfill;
    }
  });

  it('enforces MFA setup, pending-session blocking, verification, and atomic re-enrollment', async () => {
    const prevEnableMfa = env.ENABLE_MFA;
    (env as { ENABLE_MFA: boolean }).ENABLE_MFA = true;

    try {
      const agent = request.agent(app);

      const login1 = await agent
        .post('/api/v1/auth/login')
        .send({ email: testEmail, password: testPassword });
      expect(login1.status).toBe(200);
      const csrf1 = login1.body.csrfToken as string;

      const setupRes = await agent
        .post('/api/v1/auth/mfa/setup')
        .set('x-csrf-token', csrf1)
        .send({});
      expect(setupRes.status).toBe(200);
      expect(setupRes.body.secretBase32).toBeTruthy();

      const code1 = generateCurrentTotpCode(setupRes.body.secretBase32);
      const enableRes = await agent
        .post('/api/v1/auth/mfa/enable')
        .set('x-csrf-token', csrf1)
        .send({ code: code1 });
      expect(enableRes.status).toBe(200);

      // Re-calling /mfa/setup when already enabled MUST fail (never expose enrolled secret)
      const setupAgain = await agent
        .post('/api/v1/auth/mfa/setup')
        .set('x-csrf-token', csrf1)
        .send({});
      expect(setupAgain.status).toBe(403);
      expect(setupAgain.body.error.code).toBe('MFA_ALREADY_ENABLED');
      expect(setupAgain.body.secretBase32).toBeUndefined();

      // Pending MFA session must be blocked on protected routes
      const pendingAgent = request.agent(app);
      const login2 = await pendingAgent
        .post('/api/v1/auth/login')
        .send({ email: testEmail, password: testPassword });
      expect(login2.status).toBe(200);
      expect(login2.body.mfaRequired).toBe(true);
      const csrf2 = login2.body.csrfToken as string;

      expect(
        (await pendingAgent.post('/api/v1/auth/mfa/setup').set('x-csrf-token', csrf2).send({}))
          .status,
      ).toBe(403);
      expect((await pendingAgent.get('/api/v1/auth/sessions')).status).toBe(403);
      expect((await pendingAgent.get('/api/v1/business/settings')).status).toBe(403);
      expect((await pendingAgent.get('/api/v1/invoices')).status).toBe(403);

      // Verify MFA and rotate atomically
      const dbUser = await prisma.user.findUniqueOrThrow({ where: { id: testUserId } });
      const currentSecret = decryptSecret(dbUser.mfaSecretEncrypted!);
      const verifyCode = generateCurrentTotpCode(currentSecret);
      const verifyRes = await pendingAgent
        .post('/api/v1/auth/mfa/verify')
        .set('x-csrf-token', csrf2)
        .send({ code: verifyCode });
      expect(verifyRes.status).toBe(200);

      expect((await pendingAgent.get('/api/v1/auth/sessions')).status).toBe(200);

      const reauthRes = await pendingAgent
        .post('/api/v1/auth/reauth')
        .set('x-csrf-token', csrf2)
        .send({ password: testPassword, mfaCode: verifyCode });
      expect(reauthRes.status).toBe(200);

      const startRotate = await pendingAgent
        .post('/api/v1/auth/mfa/re-enroll/start')
        .set('x-csrf-token', csrf2)
        .send({});
      expect(startRotate.status).toBe(200);
      expect(startRotate.body.reEnrollToken).toBeTruthy();

      const newCode = generateCurrentTotpCode(startRotate.body.secretBase32);
      const confirmRotate = await pendingAgent
        .post('/api/v1/auth/mfa/re-enroll/confirm')
        .set('x-csrf-token', csrf2)
        .send({ reEnrollToken: startRotate.body.reEnrollToken, code: newCode });
      expect(confirmRotate.status).toBe(200);

      const updatedUser = await prisma.user.findUniqueOrThrow({ where: { id: testUserId } });
      expect(updatedUser.mfaEnabled).toBe(true);
      expect(decryptSecret(updatedUser.mfaSecretEncrypted!)).toBe(startRotate.body.secretBase32);

      // Even if user already enrolled MFA in DB, disabling ENABLE_MFA skips any 6-digit prompt
      (env as { ENABLE_MFA: boolean }).ENABLE_MFA = false;
      const noMfaAgent = request.agent(app);
      const loginNoMfa = await noMfaAgent
        .post('/api/v1/auth/login')
        .send({ email: testEmail, password: testPassword });
      expect(loginNoMfa.status).toBe(200);
      expect(loginNoMfa.body.mfaRequired).toBe(false);
      expect(loginNoMfa.body.mfaSetupRequired).toBe(false);
      expect((await noMfaAgent.get('/api/v1/business/settings')).status).toBe(200);

      await prisma.user.update({
        where: { id: testUserId },
        data: { mfaEnabled: false, mfaSecretEncrypted: null },
      });
    } finally {
      (env as { ENABLE_MFA: boolean }).ENABLE_MFA = prevEnableMfa;
    }
  });

  it('refunds retry attempts for jobs left unstarted when the batch budget expires', async () => {
    const jobs = [];
    for (let i = 0; i < 2; i++) {
      jobs.push(await prisma.outboxJob.create({ data: {
        jobType: 'PAYMENT_REMINDER',
        payloadJson: { to: `budget-${i}@example.invalid`, subject: 'Budget test' },
        status: 'PENDING',
        createdAt: new Date(946684800000 + i),
        scheduledAt: new Date(946684800000),
      } }));
    }
    const started = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(started);
    try {
      expect(await processPendingOutboxJobs(2, {
        maxDurationMs: 8000,
        deliverFn: async () => { clock.mockReturnValue(started + 9000); },
      })).toBe(1);
    } finally {
      clock.mockRestore();
    }
    const unstarted = await prisma.outboxJob.findUniqueOrThrow({ where: { id: jobs[1]!.id } });
    expect(unstarted.status).toBe('PENDING');
    expect(unstarted.attempts).toBe(0);
    expect(unstarted.lockedBy).toBeNull();
    expect(unstarted.leaseExpiresAt).toBeNull();
    await processPendingOutboxJobs(1, { deliverFn: async () => {} });
    const delivered = await prisma.outboxJob.findUniqueOrThrow({ where: { id: jobs[1]!.id } });
    expect(delivered.status).toBe('COMPLETED');
    expect(delivered.attempts).toBe(1);
  });

  it('enforces outbox claim ownership, leases, concurrent workers, crash recovery, retry exhaustion, and cron auth', async () => {
    const prevCronSecret = env.CRON_SECRET;
    (env as { CRON_SECRET?: string }).CRON_SECRET = 'cron-test-secret-12345678';

    try {
      const unauth = await request(app).post('/api/v1/internal/outbox/process');
      expect(unauth.status).toBe(401);

      // 1. Concurrent workers: only one worker claims and delivers a pending job
      const concurrentJob = await prisma.outboxJob.create({
        data: {
          jobType: 'PAYMENT_REMINDER_EMAIL',
          payloadJson: {
            to: `conc-${uniqueSuffix}@example.com`,
            subject: 'Concurrent Test',
          },
          status: 'PENDING',
          scheduledAt: new Date(Date.now() - 1000),
        },
      });

      let deliveries = 0;
      const [c1, c2] = await Promise.all([
        processPendingOutboxJobs(10, {
          workerId: 'worker-a',
          deliverFn: async () => {
            deliveries += 1;
          },
        }),
        processPendingOutboxJobs(10, {
          workerId: 'worker-b',
          deliverFn: async () => {
            deliveries += 1;
          },
        }),
      ]);
      expect(c1 + c2).toBe(1);
      expect(deliveries).toBe(1);

      // 2. Slow delivery + expired lease: worker-slow loses ownership to worker-fast
      const slowJob = await prisma.outboxJob.create({
        data: {
          jobType: 'PAYMENT_REMINDER_EMAIL',
          payloadJson: {
            to: `slow-${uniqueSuffix}@example.com`,
            subject: 'Slow Lease Test',
          },
          status: 'PENDING',
          scheduledAt: new Date(Date.now() - 1000),
        },
      });

      let fastRan = false;
      const slowResult = await processPendingOutboxJobs(10, {
        workerId: 'worker-slow',
        leaseMs: 100,
        deliverFn: async () => {
          // Wait until lease expires, then have worker-fast steal the expired lease
          await new Promise((r) => setTimeout(r, 150));
          expect(await renewOutboxLease(slowJob.id, 'wrong-owner')).toBe(false);
          const fastProcessed = await processPendingOutboxJobs(10, {
            workerId: 'worker-fast',
            deliverFn: async () => {
              fastRan = true;
            },
          });
          expect(fastProcessed).toBe(1);
        },
      });
      expect(fastRan).toBe(true);
      expect(slowResult).toBe(0); // worker-slow lost ownership so its completion update affected 0 rows

      // 3. Worker crash + retry exhaustion: expired PROCESSING job at maxAttempts becomes FAILED permanently
      const exhaustedCrashJob = await prisma.outboxJob.create({
        data: {
          jobType: 'PAYMENT_REMINDER_EMAIL',
          payloadJson: {
            to: `crash-${uniqueSuffix}@example.com`,
            subject: 'Crash Exhausted',
          },
          status: 'PROCESSING',
          attempts: 3,
          maxAttempts: 3,
          lockedBy: 'dead-worker',
          leaseExpiresAt: new Date(Date.now() - 60_000),
          scheduledAt: new Date(Date.now() - 60_000),
        },
      });

      // Authorized cron endpoint processes expired recoverable jobs and fails exhausted ones
      const cronRes = await request(app)
        .post('/api/v1/internal/outbox/process')
        .set('Authorization', 'Bearer cron-test-secret-12345678');
      expect(cronRes.status).toBe(200);
      expect(cronRes.body.ok).toBe(true);

      const refreshedExhausted = await prisma.outboxJob.findUniqueOrThrow({
        where: { id: exhaustedCrashJob.id },
      });
      expect(refreshedExhausted.status).toBe('FAILED');
      expect(refreshedExhausted.lockedBy).toBeNull();
    } finally {
      (env as { CRON_SECRET?: string }).CRON_SECRET = prevCronSecret;
    }
  });

  it('prevents stock underflow, stale PDF cache race, and CSV formula injection', async () => {
    const agent = request.agent(app);
    const login = await agent
      .post('/api/v1/auth/login')
      .send({ email: testEmail, password: testPassword });
    expect(login.status).toBe(200);
    const csrf = login.body.csrfToken as string;

    // 1. Stock underflow returns 409
    const overStockDraft = await agent
      .post('/api/v1/invoices')
      .set('x-csrf-token', csrf)
      .send({
        customerId: testCustomerId,
        issueDate: '2026-11-30',
        dueDate: '2026-12-15',
        placeOfSupplyCode: '27',
        isGstInvoice: true,
        taxMode: 'TAX_EXCLUSIVE',
        items: [
          {
            productId: testProductId,
            itemName: 'Limited Widget',
            quantity: 5,
            unitPrice: 100,
            discountType: 'NONE',
            discountValue: 0,
            taxRate: 18,
          },
        ],
      });
    expect(overStockDraft.status).toBe(201);

    const issueOverStock = await agent
      .post(`/api/v1/invoices/${overStockDraft.body.invoice.id}/issue`)
      .set('x-csrf-token', csrf)
      .set('Idempotency-Key', `stock-fail-${uniqueSuffix}`)
      .send({});
    expect(issueOverStock.status).toBe(409);

    // 2. Deterministic stale PDF race regression:
    // Read invoice at pdfRevision=1, interleave a payment (bumping pdfRevision=2) before caching -> stale PDF must NOT be cached!
    const validDraft = await agent
      .post('/api/v1/invoices')
      .set('x-csrf-token', csrf)
      .send({
        customerId: testCustomerId,
        issueDate: '2026-11-30',
        dueDate: '2026-12-15',
        placeOfSupplyCode: '27',
        isGstInvoice: true,
        taxMode: 'TAX_EXCLUSIVE',
        items: [
          {
            productId: testProductId,
            itemName: 'Limited Widget',
            quantity: 1,
            unitPrice: 100,
            discountType: 'NONE',
            discountValue: 0,
            taxRate: 18,
          },
        ],
      });
    expect(validDraft.status).toBe(201);
    const invoiceId = validDraft.body.invoice.id as string;

    const issued = await agent
      .post(`/api/v1/invoices/${invoiceId}/issue`)
      .set('x-csrf-token', csrf)
      .set('Idempotency-Key', `issue-ok-${uniqueSuffix}`)
      .send({});
    expect(issued.status).toBe(200);

    await renderOrGetInvoicePdfBuffer(invoiceId, testBusinessId, undefined, {
      onBeforeCache: async () => {
        const payRes = await agent
          .post('/api/v1/payments')
          .set('x-csrf-token', csrf)
          .send({
            invoiceId,
            amount: 50,
            paymentDate: '2026-11-30',
            method: 'UPI',
            idempotencyKey: `pay-race-${uniqueSuffix}`,
          });
        expect(payRes.status).toBe(201);
      },
    });

    const afterRace = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
    expect(afterRace.pdfPath).toBeNull();
    expect(afterRace.pdfRevision).toBe(2);

    // Subsequent PDF render caches cleanly at revision 2
    const freshPdfRes = await agent.get(`/api/v1/invoices/${invoiceId}/pdf`);
    expect(freshPdfRes.status).toBe(200);
    const afterFresh = await prisma.invoice.findUniqueOrThrow({ where: { id: invoiceId } });
    expect(afterFresh.pdfPath).toBeTruthy();

    // 3. CSV export neutralizes formula-leading customer name '=CMD("calc")'
    const csvRes = await agent.get('/api/v1/reports/sales/export.csv');
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain("'=CMD");
    expect(csvRes.text).not.toContain(',=CMD');
  });
});
