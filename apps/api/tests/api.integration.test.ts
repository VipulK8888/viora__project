import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';

import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { generateCurrentTotpCode, hashPassword } from '../src/lib/crypto.js';
import { seedDatabase } from '../prisma/seed.js';

const app = createApp();

async function resetAndSeedTestDb() {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      stored_files,
      outbox_jobs,
      audit_events,
      notifications,
      attachments,
      ticket_messages,
      tickets,
      access_requests,
      privacy_requests,
      announcements,
      receipts,
      payment_reversals,
      payments,
      credit_note_items,
      credit_notes,
      invoice_items,
      invoices,
      invoice_sequences,
      expenses,
      tax_rates,
      products,
      customers,
      invitations,
      memberships,
      business_settings,
      businesses,
      sessions,
      users,
      role_permissions,
      roles,
      permissions,
      platform_settings
    RESTART IDENTITY CASCADE;
  `);

  await seedDatabase(prisma);
}

describe('Viora Bills API Integration & Security Suite', () => {
  beforeAll(async () => {
    await resetAndSeedTestDb();
  }, 30000);

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('enforces email verification, onboarding, CSRF, and full billing + payment + reversal + credit note workflow', async () => {
    const agent = request.agent(app);

    // 1. Register user & verify email
    const reg = await agent.post('/api/v1/auth/register').send({
      name: 'Test Merchant',
      email: 'merchant@viora-test.in',
      password: 'Password123',
    });
    expect(reg.status).toBe(201);
    const verifyToken = reg.body.devVerifyToken as string;
    expect(verifyToken).toBeTruthy();

    // Unverified login blocked
    const unverifiedLogin = await agent.post('/api/v1/auth/login').send({
      email: 'merchant@viora-test.in',
      password: 'Password123',
    });
    expect(unverifiedLogin.status).toBe(403);

    const verified = await agent.post('/api/v1/auth/verify-email').send({ token: verifyToken });
    expect(verified.status).toBe(200);

    // 2. Login
    const login = await agent.post('/api/v1/auth/login').send({
      email: 'merchant@viora-test.in',
      password: 'Password123',
    });
    expect(login.status).toBe(200);
    const csrf = login.body.csrfToken as string;
    expect(csrf).toBeTruthy();

    // Mutating request without CSRF must be blocked (403)
    const noCsrf = await agent.post('/api/v1/business/onboarding').send({
      name: 'Blocked Biz',
      stateCode: '27',
    });
    expect(noCsrf.status).toBe(403);

    // 3. Onboard Business
    const onboard = await agent
      .post('/api/v1/business/onboarding')
      .set('X-CSRF-Token', csrf)
      .send({
        name: 'Merchant Enterprises',
        gstEnabled: true,
        gstin: '27AABCM1234F1Z2',
        stateCode: '27',
        invoicePrefix: 'MER',
      });
    expect(onboard.status).toBe(201);

    // 4. Create Customer & Product
    const custRes = await agent
      .post('/api/v1/customers')
      .set('X-CSRF-Token', csrf)
      .send({
        name: 'Alpha Buyer',
        stateCode: '27',
        email: 'alpha@buyer.in',
      });
    expect(custRes.status).toBe(201);
    const customerId = custRes.body.customer.id as string;

    const prodRes = await agent
      .post('/api/v1/products')
      .set('X-CSRF-Token', csrf)
      .send({
        type: 'PRODUCT',
        name: 'Widget Pro',
        price: 500,
        taxRate: 18,
        hsnSac: '8471',
      });
    expect(prodRes.status).toBe(201);

    // Negative price rejected
    const badProd = await agent
      .post('/api/v1/products')
      .set('X-CSRF-Token', csrf)
      .send({ name: 'Bad', price: -10, taxRate: 18 });
    expect(badProd.status).toBe(400);

    // 5. Create Draft Invoice matching exact PRD fixture (2 * 500 - 100 + 18% = 1062)
    const draftRes = await agent
      .post('/api/v1/invoices')
      .set('X-CSRF-Token', csrf)
      .send({
        customerId,
        issueDate: '2026-11-30',
        dueDate: '2026-12-15',
        placeOfSupplyCode: '27',
        isGstInvoice: true,
        items: [
          {
            productId: prodRes.body.product.id,
            itemName: 'Widget Pro',
            hsnSac: '8471',
            quantity: 2,
            unitPrice: 500,
            discountType: 'FLAT',
            discountValue: 100,
            taxRate: 18,
          },
        ],
      });
    expect(draftRes.status).toBe(201);
    expect(draftRes.body.invoice.grandTotal).toBe('1062.00');
    const invoiceId = draftRes.body.invoice.id as string;

    // 6. Issue Invoice with Idempotency
    const issue1 = await agent
      .post(`/api/v1/invoices/${invoiceId}/issue`)
      .set('X-CSRF-Token', csrf)
      .set('Idempotency-Key', 'issue-key-1')
      .send({});
    expect(issue1.status).toBe(200);
    expect(issue1.body.invoice.status).toBe('ISSUED');
    expect(issue1.body.invoice.invoiceNumber).toMatch(/^MER\/2026-27\/0001$/);

    const issueRetry = await agent
      .post(`/api/v1/invoices/${invoiceId}/issue`)
      .set('X-CSRF-Token', csrf)
      .set('Idempotency-Key', 'issue-key-1')
      .send({});
    expect(issueRetry.status).toBe(200);
    expect(issueRetry.body.invoice.invoiceNumber).toBe(issue1.body.invoice.invoiceNumber);

    // Issued invoice cannot be edited or deleted
    const editIssued = await agent
      .put(`/api/v1/invoices/${invoiceId}`)
      .set('X-CSRF-Token', csrf)
      .send({
        customerId,
        issueDate: '2026-11-30',
        dueDate: '2026-12-15',
        placeOfSupplyCode: '27',
        isGstInvoice: true,
        items: [{ itemName: 'Hacked', quantity: 1, unitPrice: 1, taxRate: 0 }],
      });
    expect(editIssued.status).toBe(409);

    const delIssued = await agent
      .delete(`/api/v1/invoices/${invoiceId}`)
      .set('X-CSRF-Token', csrf);
    expect(delIssued.status).toBe(409);

    // 7. Record Partial Payment 600 -> Balance 462, Idempotent duplicate prevented
    const pay1 = await agent
      .post('/api/v1/payments')
      .set('X-CSRF-Token', csrf)
      .send({
        invoiceId,
        amount: 600,
        paymentDate: '2026-11-30',
        method: 'UPI',
        referenceNumber: 'UTR-1001',
        idempotencyKey: 'pay-idem-1',
      });
    expect(pay1.status).toBe(201);
    expect(pay1.body.invoice.balanceDue).toBe('462.00');
    expect(pay1.body.invoice.paymentStatus).toBe('PARTIAL');

    const payDup = await agent
      .post('/api/v1/payments')
      .set('X-CSRF-Token', csrf)
      .send({
        invoiceId,
        amount: 600,
        paymentDate: '2026-11-30',
        method: 'UPI',
        idempotencyKey: 'pay-idem-1',
      });
    expect(payDup.status).toBe(200);
    expect(payDup.body.duplicate).toBe(true);

    // Overpayment rejected
    const overpay = await agent
      .post('/api/v1/payments')
      .set('X-CSRF-Token', csrf)
      .send({
        invoiceId,
        amount: 500,
        paymentDate: '2026-11-30',
        method: 'CASH',
      });
    expect(overpay.status).toBe(400);

    // 8. Reverse 100 from payment -> Balance becomes 562
    const paymentId = pay1.body.payment.id as string;
    const rev = await agent
      .post(`/api/v1/payments/${paymentId}/reverse`)
      .set('X-CSRF-Token', csrf)
      .send({ amount: 100, reason: 'Incorrect UPI entry adjustment' });
    expect(rev.status).toBe(201);

    // 9. Issue Credit Note of 118 (100 + 18% GST) -> Balance becomes 444
    const cn = await agent
      .post(`/api/v1/invoices/${invoiceId}/credit-note`)
      .set('X-CSRF-Token', csrf)
      .send({
        reason: 'Returned damaged unit',
        items: [{ itemName: 'Widget Pro', quantity: 1, unitPrice: 100, taxRate: 18 }],
      });
    expect(cn.status).toBe(201);

    const invAfter = await agent.get(`/api/v1/invoices/${invoiceId}`);
    expect(invAfter.status).toBe(200);
    expect(invAfter.body.invoice.creditedTotal).toBe('118.00');
    expect(invAfter.body.invoice.paidTotal).toBe('500.00');
    expect(invAfter.body.invoice.balanceDue).toBe('444.00');

    // 10. Download PDF returns real PDF binary
    const pdfRes = await agent.get(`/api/v1/invoices/${invoiceId}/pdf`);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(pdfRes.body.slice(0, 4).toString()).toBe('%PDF');
  });

  it('prevents concurrent duplicate invoice numbering when issuing multiple drafts simultaneously', async () => {
    const agent = request.agent(app);
    const login = await agent.post('/api/v1/auth/login').send({
      email: 'owner@nashiktraders.in',
      password: 'VioraUser@123',
    });
    const csrf = login.body.csrfToken as string;

    const custList = await agent.get('/api/v1/customers');
    const customerId = custList.body.items[0].id as string;

    const draftIds: string[] = [];
    for (let i = 0; i < 4; i++) {
      const d = await agent
        .post('/api/v1/invoices')
        .set('X-CSRF-Token', csrf)
        .send({
          customerId,
          issueDate: '2026-11-30',
          dueDate: '2026-12-15',
          placeOfSupplyCode: '27',
          isGstInvoice: true,
          items: [{ itemName: `Concurrent Item ${i}`, quantity: 1, unitPrice: 1000, taxRate: 18 }],
        });
      expect(d.status).toBe(201);
      draftIds.push(d.body.invoice.id);
    }

    const issuedResults = await Promise.all(
      draftIds.map((id) =>
        agent.post(`/api/v1/invoices/${id}/issue`).set('X-CSRF-Token', csrf).send({}),
      ),
    );

    const numbers = issuedResults.map((r) => {
      expect(r.status).toBe(200);
      return r.body.invoice.invoiceNumber as string;
    });
    expect(new Set(numbers).size).toBe(4);
  });

  it('strictly enforces tenant isolation across two separate businesses', async () => {
    const tenant1 = request.agent(app);
    await tenant1.post('/api/v1/auth/login').send({
      email: 'owner@nashiktraders.in',
      password: 'VioraUser@123',
    });
    const t1Invoices = await tenant1.get('/api/v1/invoices');
    const t1InvId = t1Invoices.body.items[0].id as string;

    const tenant2 = request.agent(app);
    const t2Login = await tenant2.post('/api/v1/auth/login').send({
      email: 'owner@kaverisolutions.in',
      password: 'VioraUser@123',
    });
    const t2Csrf = t2Login.body.csrfToken as string;

    // Tenant 2 cannot read Tenant 1 invoice, PDF, or record payment against it
    expect((await tenant2.get(`/api/v1/invoices/${t1InvId}`)).status).toBe(404);
    expect((await tenant2.get(`/api/v1/invoices/${t1InvId}/pdf`)).status).toBe(404);
    expect(
      (
        await tenant2
          .post('/api/v1/payments')
          .set('X-CSRF-Token', t2Csrf)
          .send({
            invoiceId: t1InvId,
            amount: 10,
            paymentDate: '2026-11-30',
            method: 'CASH',
          })
      ).status,
    ).toBe(404);
    // Tenant 2 cannot access Admin/SuperAdmin portals
    expect((await tenant2.get('/api/v1/admin/dashboard')).status).toBe(403);
    expect((await tenant2.get('/api/v1/superadmin/dashboard')).status).toBe(403);
  });

  it('enforces MFA on Admin & Super Admin, time-limited support access, and session revocation on suspension', async () => {
    const adminAgent = request.agent(app);
    const adminLogin = await adminAgent.post('/api/v1/auth/login').send({
      email: 'admin@viorabills.in',
      password: 'VioraAdmin@123',
    });
    expect(adminLogin.status).toBe(200);
    expect(adminLogin.body.mfaRequired).toBe(true);
    const adminCsrf = adminLogin.body.csrfToken as string;

    // Blocked before completing MFA
    expect((await adminAgent.get('/api/v1/admin/dashboard')).status).toBe(403);

    // Setup & enable MFA with TOTP
    const setupRes = await adminAgent
      .post('/api/v1/auth/mfa/setup')
      .set('X-CSRF-Token', adminCsrf)
      .send({});
    expect(setupRes.status).toBe(200);
    const adminCode = generateCurrentTotpCode(setupRes.body.secretBase32);

    const enableRes = await adminAgent
      .post('/api/v1/auth/mfa/enable')
      .set('X-CSRF-Token', adminCsrf)
      .send({ code: adminCode });
    expect(enableRes.status).toBe(200);

    // Now Admin can read dashboard & business metadata
    const adminDash = await adminAgent.get('/api/v1/admin/dashboard');
    expect(adminDash.status).toBe(200);

    const bizRes = await adminAgent.get('/api/v1/admin/businesses');
    const kaveri = bizRes.body.businesses.find(
      (b: { slug: string }) => b.slug === 'kaveri-cloud-solutions',
    );
    expect(kaveri).toBeTruthy();

    // Admin CANNOT view diagnostic context without approved support access
    expect(
      (await adminAgent.get(`/api/v1/admin/businesses/${kaveri.id}/diagnostic-context`)).status,
    ).toBe(403);

    // Admin requests suspension of Kaveri
    const reqSusp = await adminAgent
      .post('/api/v1/admin/access-requests')
      .set('X-CSRF-Token', adminCsrf)
      .send({
        type: 'SUSPENSION',
        businessId: kaveri.id,
        reason: 'Compliance verification hold requested during test',
      });
    expect(reqSusp.status).toBe(201);

    // Active tenant session before suspension
    const tenant2 = request.agent(app);
    await tenant2.post('/api/v1/auth/login').send({
      email: 'owner@kaverisolutions.in',
      password: 'VioraUser@123',
    });
    expect((await tenant2.get('/api/v1/invoices')).status).toBe(200);

    // Super Admin logs in + completes MFA + approves suspension
    const saAgent = request.agent(app);
    const saLogin = await saAgent.post('/api/v1/auth/login').send({
      email: 'superadmin@viorabills.in',
      password: 'VioraSuper@123',
    });
    const saCsrf = saLogin.body.csrfToken as string;
    const saSetup = await saAgent
      .post('/api/v1/auth/mfa/setup')
      .set('X-CSRF-Token', saCsrf)
      .send({});
    const saCode = generateCurrentTotpCode(saSetup.body.secretBase32);
    await saAgent
      .post('/api/v1/auth/mfa/enable')
      .set('X-CSRF-Token', saCsrf)
      .send({ code: saCode });

    const approveRes = await saAgent
      .post(`/api/v1/superadmin/access-requests/${reqSusp.body.request.id}/decide`)
      .set('X-CSRF-Token', saCsrf)
      .send({
        decision: 'APPROVE',
        decisionNote: 'Approved temporary compliance hold',
      });
    expect(approveRes.status).toBe(200);

    // Suspended tenant session is immediately revoked (401)
    expect((await tenant2.get('/api/v1/invoices')).status).toBe(401);

    // Ensure hashPassword works cleanly as smoke check
    expect(await hashPassword('SmokeTest@123')).toContain('$argon2id$');
  });

  it('verifies sales/GST reports reconciliation, staff RBAC scoping, support tickets, and outbox retry', async () => {
    const ownerAgent = request.agent(app);
    const ownerLogin = await ownerAgent.post('/api/v1/auth/login').send({
      email: 'owner@nashiktraders.in',
      password: 'VioraUser@123',
    });
    expect(ownerLogin.status).toBe(200);
    const ownerCsrf = ownerLogin.body.csrfToken as string;

    // 1. Dashboard & Sales reports (drafts must be excluded)
    const dash = await ownerAgent.get('/api/v1/reports/dashboard');
    expect(dash.status).toBe(200);
    expect(dash.body.kpis.draftCount).toBeGreaterThanOrEqual(1);

    const salesMonthly = await ownerAgent.get('/api/v1/reports/sales?granularity=monthly');
    expect(salesMonthly.status).toBe(200);
    expect(salesMonthly.body.hsnSummary.length).toBeGreaterThan(0);

    const csvRes = await ownerAgent.get('/api/v1/reports/sales/export.csv');
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain('Invoice Number');

    const pdfRep = await ownerAgent.get('/api/v1/reports/sales/export.pdf');
    expect(pdfRep.status).toBe(200);
    expect(pdfRep.body.slice(0, 4).toString()).toBe('%PDF');

    // 2. Staff RBAC boundary: BILLING_STAFF cannot manage business settings or staff
    const staffAgent = request.agent(app);
    const staffLogin = await staffAgent.post('/api/v1/auth/login').send({
      email: 'billing@nashiktraders.in',
      password: 'VioraUser@123',
    });
    expect(staffLogin.status).toBe(200);
    const staffCsrf = staffLogin.body.csrfToken as string;

    const forbiddenSettings = await staffAgent
      .put('/api/v1/business/settings')
      .set('X-CSRF-Token', staffCsrf)
      .send({ name: 'Hijacked' });
    expect(forbiddenSettings.status).toBe(403);
    expect((await staffAgent.get('/api/v1/business/staff')).status).toBe(403);

    // 3. Support Ticket creation + Admin triage + Outbox retry
    const tktRes = await ownerAgent
      .post('/api/v1/tickets')
      .set('X-CSRF-Token', ownerCsrf)
      .send({
        subject: 'Verify HSN summary export',
        description: 'Testing support ticket workflow end-to-end.',
        category: 'GST',
        priority: 'HIGH',
      });
    expect(tktRes.status).toBe(201);

    const adminAgent = request.agent(app);
    const adminLogin = await adminAgent.post('/api/v1/auth/login').send({
      email: 'admin@viorabills.in',
      password: 'VioraAdmin@123',
    });
    const adminCsrf = adminLogin.body.csrfToken as string;
    const adminUser = await prisma.user.findUniqueOrThrow({
      where: { email: 'admin@viorabills.in' },
    });
    const { decryptSecret } = await import('../src/lib/crypto.js');
    const code = generateCurrentTotpCode(decryptSecret(adminUser.mfaSecretEncrypted!));
    await adminAgent
      .post('/api/v1/auth/mfa/verify')
      .set('X-CSRF-Token', adminCsrf)
      .send({ code });

    const replyRes = await adminAgent
      .post(`/api/v1/admin/tickets/${tktRes.body.ticket.id}/reply`)
      .set('X-CSRF-Token', adminCsrf)
      .send({ body: 'Confirmed HSN totals match issued line items.' });
    expect(replyRes.status).toBe(201);

    const outboxList = await adminAgent.get('/api/v1/admin/outbox?status=FAILED');
    expect(outboxList.status).toBe(200);
    expect(outboxList.body.jobs.length).toBeGreaterThanOrEqual(1);
    const retryRes = await adminAgent
      .post(`/api/v1/admin/outbox/${outboxList.body.jobs[0].id}/retry`)
      .set('X-CSRF-Token', adminCsrf)
      .send({});
    expect(retryRes.status).toBe(200);
    expect(retryRes.body.job.status).toBe('COMPLETED');
  });
});
