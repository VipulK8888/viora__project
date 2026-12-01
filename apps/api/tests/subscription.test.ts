import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { assertIsolatedTestDatabase } from './setup.js';
import { createApp } from '../src/app.js';
import { ensureBaseRolesAndSettings } from '../src/lib/bootstrap.js';
import { prisma } from '../src/lib/prisma.js';
import { hashPassword } from '../src/lib/crypto.js';

const app = createApp();

// Minimal valid 1x1 PNG buffer
const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
);

describe('Subscription Quota, Super Admin Pricing/QR & Admin Verification', () => {
  const suffix = Date.now().toString(36);
  const password = 'SubPassword#2026';
  let ownerEmail: string;
  let adminEmail: string;
  let superEmail: string;
  let businessId: string;
  let customerId: string;

  beforeAll(async () => {
    assertIsolatedTestDatabase();
    await ensureBaseRolesAndSettings();

    const passwordHash = await hashPassword(password);
    const ownerRole = await prisma.role.findUniqueOrThrow({ where: { code: 'OWNER' } });

    ownerEmail = `sub-owner-${suffix}@vioratest.local`;
    adminEmail = `sub-admin-${suffix}@vioratest.local`;
    superEmail = `sub-super-${suffix}@vioratest.local`;

    const [owner, _admin, _superAdmin] = await Promise.all([
      prisma.user.create({
        data: {
          name: 'Sub Owner',
          email: ownerEmail,
          passwordHash,
          platformRole: 'USER',
          status: 'ACTIVE',
          emailVerifiedAt: new Date(),
        },
      }),
      prisma.user.create({
        data: {
          name: 'Sub Admin',
          email: adminEmail,
          passwordHash,
          platformRole: 'ADMIN',
          status: 'ACTIVE',
          emailVerifiedAt: new Date(),
        },
      }),
      prisma.user.create({
        data: {
          name: 'Sub Super Admin',
          email: superEmail,
          passwordHash,
          platformRole: 'SUPER_ADMIN',
          status: 'ACTIVE',
          emailVerifiedAt: new Date(),
        },
      }),
    ]);

    const biz = await prisma.business.create({
      data: {
        name: `SubBiz ${suffix}`,
        slug: `sub-biz-${suffix}`,
        owner: { connect: { id: owner.id } },
        status: 'ACTIVE',
        subscriptionPlan: 'FREE',
        settings: {
          create: {
            gstEnabled: true,
            stateCode: '27',
            state: 'Maharashtra',
            invoicePrefix: `SUB${suffix.slice(-3).toUpperCase()}`,
          },
        },
        memberships: {
          create: {
            userId: owner.id,
            roleId: ownerRole.id,
            status: 'ACTIVE',
          },
        },
      },
    });
    businessId = biz.id;

    const customer = await prisma.customer.create({
      data: {
        businessId: biz.id,
        name: 'Quota Test Customer',
        stateCode: '27',
        state: 'Maharashtra',
      },
    });
    customerId = customer.id;
  }, 20000);

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('enforces 10 bills/day for FREE users, restricts pricing/QR to SUPER_ADMIN, and unlocks unlimited after ADMIN verifies payment', async () => {
    const ownerAgent = request.agent(app);
    const adminAgent = request.agent(app);
    const superAgent = request.agent(app);

    const ownerLogin = await ownerAgent
      .post('/api/v1/auth/login')
      .send({ email: ownerEmail, password });
    expect(ownerLogin.status).toBe(200);
    const ownerCsrf = ownerLogin.body.csrfToken as string;

    const adminLogin = await adminAgent
      .post('/api/v1/auth/login')
      .send({ email: adminEmail, password });
    expect(adminLogin.status).toBe(200);
    const adminCsrf = adminLogin.body.csrfToken as string;

    const superLogin = await superAgent
      .post('/api/v1/auth/login')
      .send({ email: superEmail, password });
    expect(superLogin.status).toBe(200);
    const superCsrf = superLogin.body.csrfToken as string;

    // 1. Admin CANNOT create admins, update subscription price, or upload QR code
    const adminCreateAttempt = await adminAgent
      .post('/api/v1/superadmin/admins')
      .set('x-csrf-token', adminCsrf)
      .send({ name: 'Rogue Admin', email: `rogue-${suffix}@vioratest.local`, password });
    expect(adminCreateAttempt.status).toBe(403);

    const adminConfigAttempt = await adminAgent
      .put('/api/v1/superadmin/subscription/config')
      .set('x-csrf-token', adminCsrf)
      .send({ planName: 'Hack', priceInr: 1, durationDays: 365 });
    expect(adminConfigAttempt.status).toBe(403);

    const adminQrAttempt = await adminAgent
      .post('/api/v1/superadmin/subscription/qr')
      .set('x-csrf-token', adminCsrf)
      .attach('qr', TINY_PNG, { filename: 'qr.png', contentType: 'image/png' });
    expect(adminQrAttempt.status).toBe(403);

    // 2. Super Admin re-auths, can create an admin, updates price, and uploads payment QR
    const reauth = await superAgent
      .post('/api/v1/auth/reauth')
      .set('x-csrf-token', superCsrf)
      .send({ password });
    expect(reauth.status).toBe(200);

    const superCreateAdmin = await superAgent
      .post('/api/v1/superadmin/admins')
      .set('x-csrf-token', superCsrf)
      .send({
        name: 'Created Admin',
        email: `created-admin-${suffix}@vioratest.local`,
        password,
      });
    expect(superCreateAdmin.status).toBe(201);
    expect(superCreateAdmin.body.admin.platformRole).toBe('ADMIN');

    const updatePrice = await superAgent
      .put('/api/v1/superadmin/subscription/config')
      .set('x-csrf-token', superCsrf)
      .send({ planName: 'Viora Pro', priceInr: 799, durationDays: 30, upiId: 'viora@upi' });
    expect(updatePrice.status).toBe(200);
    expect(updatePrice.body.config.priceInr).toBe('799.00');

    const uploadQr = await superAgent
      .post('/api/v1/superadmin/subscription/qr')
      .set('x-csrf-token', superCsrf)
      .attach('qr', TINY_PNG, { filename: 'qr.png', contentType: 'image/png' });
    expect(uploadQr.status).toBe(200);
    expect(uploadQr.body.hasQrCode).toBe(true);

    // 3. Free user issues 10 bills successfully, 11th is blocked with 403 DAILY_BILL_LIMIT_REACHED
    const createAndIssue = async (idx: number) => {
      const draft = await ownerAgent
        .post('/api/v1/invoices')
        .set('x-csrf-token', ownerCsrf)
        .send({
          customerId,
          issueDate: '2026-12-01',
          dueDate: '2026-12-15',
          placeOfSupplyCode: '27',
          isGstInvoice: true,
          taxMode: 'TAX_EXCLUSIVE',
          items: [
            {
              itemName: `Bill Item ${idx}`,
              quantity: 1,
              unitPrice: 100,
              discountType: 'NONE',
              discountValue: 0,
              taxRate: 18,
            },
          ],
        });
      expect(draft.status).toBe(201);
      return ownerAgent
        .post(`/api/v1/invoices/${draft.body.invoice.id}/issue`)
        .set('x-csrf-token', ownerCsrf)
        .set('Idempotency-Key', `sub-issue-${suffix}-${idx}`)
        .send({});
    };

    for (let i = 1; i <= 10; i += 1) {
      const res = await createAndIssue(i);
      expect(res.status).toBe(200);
    }

    const eleventh = await createAndIssue(11);
    expect(eleventh.status).toBe(403);
    expect(eleventh.body.error.code).toBe('DAILY_BILL_LIMIT_REACHED');

    // 4. User views Super Admin's price & QR on screen and submits UTR
    const subStatus = await ownerAgent.get('/api/v1/business/subscription');
    expect(subStatus.status).toBe(200);
    expect(subStatus.body.subscription.plan).toBe('FREE');
    expect(subStatus.body.subscription.issuedToday).toBe(10);
    expect(subStatus.body.subscription.remainingToday).toBe(0);
    expect(subStatus.body.offer.priceInr).toBe('799.00');
    expect(subStatus.body.offer.hasQrCode).toBe(true);

    const qrRes = await ownerAgent.get('/api/v1/business/subscription/qr');
    expect(qrRes.status).toBe(200);
    expect(qrRes.headers['content-type']).toContain('image/png');

    const paySubmit = await ownerAgent
      .post('/api/v1/business/subscription/payments')
      .set('x-csrf-token', ownerCsrf)
      .send({ utrReference: `UTR${suffix}999`, notes: 'Paid via UPI' });
    expect(paySubmit.status).toBe(201);
    const paymentId = paySubmit.body.payment.id as string;

    // 5. Super Admin dashboard shows pending payment metrics accurately before review
    const saDashBefore = await superAgent.get('/api/v1/superadmin/dashboard');
    expect(saDashBefore.status).toBe(200);
    expect(saDashBefore.body.kpis.totalUsers).toBeGreaterThanOrEqual(1);
    expect(saDashBefore.body.kpis.totalAdmins).toBeGreaterThanOrEqual(2);
    expect(saDashBefore.body.kpis.freeUsers).toBeGreaterThanOrEqual(1);
    expect(saDashBefore.body.kpis.pendingSubscriptionPayments).toBeGreaterThanOrEqual(1);
    expect(Number(saDashBefore.body.kpis.pendingSubscriptionAmount)).toBeGreaterThanOrEqual(799);

    // Admin checks payment received and verifies it
    const adminList = await adminAgent.get('/api/v1/admin/subscriptions?status=PENDING');
    expect(adminList.status).toBe(200);
    expect(adminList.body.payments.some((p: { id: string }) => p.id === paymentId)).toBe(true);

    const verifyRes = await adminAgent
      .post(`/api/v1/admin/subscriptions/${paymentId}/review`)
      .set('x-csrf-token', adminCsrf)
      .send({ decision: 'VERIFIED', reviewNote: 'Confirmed in bank statement' });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.business.subscriptionPlan).toBe('PAID');

    // Super Admin dashboard reflects updated Paid Users and Pending Payments counts after verification
    const saDashAfter = await superAgent.get('/api/v1/superadmin/dashboard');
    expect(saDashAfter.status).toBe(200);
    expect(saDashAfter.body.kpis.paidUsers).toBe(saDashBefore.body.kpis.paidUsers + 1);
    expect(saDashAfter.body.kpis.pendingSubscriptionPayments).toBe(
      saDashBefore.body.kpis.pendingSubscriptionPayments - 1,
    );
    expect(Number(saDashAfter.body.kpis.pendingSubscriptionAmount)).toBeCloseTo(
      Number(saDashBefore.body.kpis.pendingSubscriptionAmount) - 799,
      2,
    );

    // 6. Now user has PAID plan and can issue the 12th bill without daily limit
    const twelfth = await createAndIssue(12);
    expect(twelfth.status).toBe(200);

    const updatedBiz = await prisma.business.findUniqueOrThrow({ where: { id: businessId } });
    expect(updatedBiz.subscriptionPlan).toBe('PAID');
    expect(updatedBiz.subscriptionExpiresAt).toBeTruthy();
  }, 30000);
});
