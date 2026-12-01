import 'dotenv/config';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import {
  BUSINESS_ROLE_PERMISSIONS,
  PLATFORM_ROLE_PERMISSIONS,
  PERMISSIONS,
  calculateInvoiceTotals,
  getIndianFinancialYear,
} from '@viora/shared';
import { hashPassword } from '../src/lib/crypto.js';

const defaultPrisma = new PrismaClient();

async function seedRolesAndPermissions(prisma: PrismaClient) {
  const permissionEntries = Object.values(PERMISSIONS).map((code) => ({
    code,
    module: code.split(':')[0] || 'core',
    description: `Permission: ${code}`,
  }));

  for (const p of permissionEntries) {
    await prisma.permission.upsert({
      where: { code: p.code },
      create: p,
      update: { module: p.module, description: p.description },
    });
  }

  const allPerms = await prisma.permission.findMany();
  const permIdByCode = new Map(allPerms.map((p) => [p.code, p.id]));

  const roleDefs: Array<{
    code: string;
    name: string;
    description: string;
    scope: 'BUSINESS' | 'PLATFORM';
    perms: readonly string[];
  }> = [
    {
      code: 'OWNER',
      name: 'Business Owner',
      description: 'Full access to business profile, billing, staff, reports, and privacy requests.',
      scope: 'BUSINESS',
      perms: BUSINESS_ROLE_PERMISSIONS.OWNER,
    },
    {
      code: 'MANAGER',
      name: 'Business Manager',
      description: 'Manage customers, products, invoices, payments, and reports.',
      scope: 'BUSINESS',
      perms: BUSINESS_ROLE_PERMISSIONS.MANAGER,
    },
    {
      code: 'BILLING_STAFF',
      name: 'Billing Executive',
      description: 'Create/issue invoices, manage customers, and record customer payments.',
      scope: 'BUSINESS',
      perms: BUSINESS_ROLE_PERMISSIONS.BILLING_STAFF,
    },
    {
      code: 'ACCOUNTANT',
      name: 'Accountant',
      description: 'Review invoices, record/reverse payments, issue credit notes, and export reports.',
      scope: 'BUSINESS',
      perms: BUSINESS_ROLE_PERMISSIONS.ACCOUNTANT,
    },
    {
      code: 'VIEWER',
      name: 'Read-Only Viewer',
      description: 'View customers, products, invoices, payments, and sales reports.',
      scope: 'BUSINESS',
      perms: BUSINESS_ROLE_PERMISSIONS.VIEWER,
    },
    {
      code: 'ADMIN',
      name: 'Platform Operations Admin',
      description: 'Handle support tickets, business metadata review, job retries, and announcements.',
      scope: 'PLATFORM',
      perms: PLATFORM_ROLE_PERMISSIONS.ADMIN,
    },
    {
      code: 'SUPER_ADMIN',
      name: 'Super Admin',
      description: 'Full platform governance, admin lifecycle, approvals, security audit, and configuration.',
      scope: 'PLATFORM',
      perms: PLATFORM_ROLE_PERMISSIONS.SUPER_ADMIN,
    },
  ];

  for (const def of roleDefs) {
    const role = await prisma.role.upsert({
      where: { code: def.code },
      create: {
        code: def.code,
        name: def.name,
        description: def.description,
        scope: def.scope,
      },
      update: {
        name: def.name,
        description: def.description,
        scope: def.scope,
      },
    });

    await prisma.rolePermission.deleteMany({ where: { roleId: role.id } });
    const links = def.perms
      .map((code) => permIdByCode.get(code))
      .filter((id): id is string => Boolean(id))
      .map((permissionId) => ({ roleId: role.id, permissionId }));

    if (links.length) {
      await prisma.rolePermission.createMany({ data: links });
    }
  }
}

async function seedPlatformSettings(prisma: PrismaClient) {
  const defaults = [
    {
      key: 'feature_flags',
      description: 'Global feature toggles controlled by Super Admin',
      valueJson: {
        enablePublicRegistration: true,
        enableStaffInvites: true,
        enableExpenses: true,
        enableStockTracking: true,
        enableWhatsappShare: true,
        maintenanceMode: false,
      },
    },
    {
      key: 'tax_defaults',
      description: 'Default GST rates and financial year rules',
      valueJson: {
        defaultCountry: 'IN',
        currency: 'INR',
        defaultGstRate: 18,
        supportedGstSlabs: [0, 5, 12, 18, 28],
        defaultFinancialYearRule: 'APRIL_MARCH',
      },
    },
    {
      key: 'backup_policy',
      description: 'Database backup & disaster recovery targets',
      valueJson: {
        rpoHours: 24,
        rtoHours: 4,
        schedule: '02:00 IST Daily Encrypted Snapshot',
        lastVerifiedAt: new Date().toISOString(),
        status: 'VERIFIED',
      },
    },
  ];

  for (const s of defaults) {
    await prisma.platformSetting.upsert({
      where: { key: s.key },
      create: s,
      update: {},
    });
  }
}

export async function seedDatabase(prisma: PrismaClient = defaultPrisma) {
  console.log('Seeding Viora Bills database...');
  await seedRolesAndPermissions(prisma);
  await seedPlatformSettings(prisma);

  const existingOwner = await prisma.user.findUnique({
    where: { email: 'owner@nashiktraders.in' },
  });
  if (existingOwner) {
    console.log('Demo seed data already present; roles and settings synced.');
    return;
  }

  const [ownerRole, staffRole] = await Promise.all([
    prisma.role.findUniqueOrThrow({ where: { code: 'OWNER' } }),
    prisma.role.findUniqueOrThrow({ where: { code: 'BILLING_STAFF' } }),
  ]);

  const [userPass, adminPass, superPass] = await Promise.all([
    hashPassword('VioraUser@123'),
    hashPassword('VioraAdmin@123'),
    hashPassword('VioraSuper@123'),
  ]);

  const owner = await prisma.user.create({
    data: {
      name: 'Yash Kamble',
      email: 'owner@nashiktraders.in',
      phone: '+91 98230 11223',
      birthday: '1995-05-14',
      passwordHash: userPass,
      platformRole: 'USER',
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
    },
  });

  const staff = await prisma.user.create({
    data: {
      name: 'Priya Deshmukh',
      email: 'billing@nashiktraders.in',
      phone: '+91 98230 44556',
      birthday: '1996-08-22',
      passwordHash: userPass,
      platformRole: 'USER',
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
    },
  });

  const owner2 = await prisma.user.create({
    data: {
      name: 'Arjun Nair',
      email: 'owner@kaverisolutions.in',
      phone: '+91 98450 77889',
      birthday: '1994-11-03',
      passwordHash: userPass,
      platformRole: 'USER',
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
    },
  });

  const admin = await prisma.user.create({
    data: {
      name: 'Vipul Kumawat',
      email: 'admin@viorabills.in',
      passwordHash: adminPass,
      platformRole: 'ADMIN',
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
    },
  });

  const superAdmin = await prisma.user.create({
    data: {
      name: 'Viora Super Admin',
      email: 'superadmin@viorabills.in',
      passwordHash: superPass,
      platformRole: 'SUPER_ADMIN',
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
    },
  });

  // Business 1: Nashik Precision Tech (Maharashtra - State 27)
  const biz1 = await prisma.business.create({
    data: {
      name: 'Nashik Precision Tech Pvt Ltd',
      legalName: 'Nashik Precision Tech Private Limited',
      slug: 'nashik-precision-tech',
      ownerId: owner.id,
      status: 'ACTIVE',
    },
  });

  await prisma.businessSettings.create({
    data: {
      businessId: biz1.id,
      gstEnabled: true,
      gstin: '27AABCN4821F1Z8',
      pan: 'AABCN4821F',
      phone: '+91 253 240 8890',
      email: 'accounts@nashiktraders.in',
      website: 'https://nashikprecision.in',
      addressLine1: 'Plot 14, Ambad MIDC Industrial Area',
      city: 'Nashik',
      state: 'Maharashtra',
      stateCode: '27',
      pincode: '422010',
      bankName: 'HDFC Bank Ltd',
      bankAccountNumber: '50200048291033',
      bankIfsc: 'HDFC0000412',
      bankBranch: 'College Road, Nashik',
      upiId: 'nashikprecision@hdfcbank',
      invoicePrefix: 'NPT',
      creditNotePrefix: 'CN',
      receiptPrefix: 'RCP',
      invoiceTemplate: 'MODERN',
      defaultTerms:
        '1. Payment due within 15 days.\n2. Subject to Nashik jurisdiction.\n3. Interest @ 18% p.a. on overdue invoices.',
    },
  });

  await prisma.businessMembership.createMany({
    data: [
      { userId: owner.id, businessId: biz1.id, roleId: ownerRole.id, status: 'ACTIVE' },
      { userId: staff.id, businessId: biz1.id, roleId: staffRole.id, status: 'ACTIVE' },
    ],
  });

  await prisma.taxRate.createMany({
    data: [
      { businessId: biz1.id, name: 'GST 0%', rate: 0 },
      { businessId: biz1.id, name: 'GST 5%', rate: 5 },
      { businessId: biz1.id, name: 'GST 12%', rate: 12 },
      { businessId: biz1.id, name: 'GST 18%', rate: 18, isDefault: true },
      { businessId: biz1.id, name: 'GST 28%', rate: 28 },
    ],
  });

  const [c1, c2, c3, c4] = await Promise.all([
    prisma.customer.create({
      data: {
        businessId: biz1.id,
        name: 'Rohan Patil',
        companyName: 'Sahyadri Agro Systems',
        phone: '+91 98221 55661',
        email: 'finance@sahyadriagro.in',
        gstin: '27AABCS1122D1Z4',
        state: 'Maharashtra',
        stateCode: '27',
        billingAddress: 'Gat 42, Panchavati, Nashik, MH 422003',
        shippingAddress: 'Gat 42, Panchavati, Nashik, MH 422003',
      },
    }),
    prisma.customer.create({
      data: {
        businessId: biz1.id,
        name: 'Meera Krishnan',
        companyName: 'Deccan Robotics LLP',
        phone: '+91 98451 99201',
        email: 'billing@deccanrobotics.in',
        gstin: '29AABCD9012E1Z7',
        state: 'Karnataka',
        stateCode: '29',
        billingAddress: '12th Main, Indiranagar, Bengaluru, KA 560038',
        shippingAddress: '12th Main, Indiranagar, Bengaluru, KA 560038',
      },
    }),
    prisma.customer.create({
      data: {
        businessId: biz1.id,
        name: 'Sanket Joshi',
        companyName: 'Godavari Logistics',
        phone: '+91 94222 10394',
        email: 'accounts@godavarilogistics.in',
        gstin: '27AABCG7781N1Z9',
        state: 'Maharashtra',
        stateCode: '27',
        billingAddress: 'Mumbai-Agra Road, Dwarka, Nashik, MH 422011',
      },
    }),
    prisma.customer.create({
      data: {
        businessId: biz1.id,
        name: 'Ananya Verma',
        companyName: 'Verma Retail Studio',
        phone: '+91 98111 33445',
        email: 'ananya@vermastudio.in',
        state: 'Gujarat',
        stateCode: '24',
        billingAddress: 'SG Highway, Ahmedabad, GJ 380054',
      },
    }),
  ]);

  const [p1, p2, p3, p4] = await Promise.all([
    prisma.product.create({
      data: {
        businessId: biz1.id,
        type: 'PRODUCT',
        sku: 'NPT-PLC-101',
        name: 'Industrial IoT Sensor Gateway',
        description: 'RS485 Modbus WiFi/4G telemetry gateway',
        unit: 'Nos',
        price: 8500,
        taxRate: 18,
        hsnSac: '85176290',
        trackStock: true,
        stockQuantity: 18,
        lowStockThreshold: 5,
      },
    }),
    prisma.product.create({
      data: {
        businessId: biz1.id,
        type: 'SERVICE',
        sku: 'NPT-AMC-201',
        name: 'Annual Calibration & Cloud Telemetry AMC',
        description: '12-month uptime SLA and quarterly sensor calibration',
        unit: 'Year',
        price: 12000,
        taxRate: 18,
        hsnSac: '998314',
        trackStock: false,
      },
    }),
    prisma.product.create({
      data: {
        businessId: biz1.id,
        type: 'PRODUCT',
        sku: 'NPT-CBL-305',
        name: 'Shielded Control Cable (100m Roll)',
        description: '4-core armored industrial grade cable',
        unit: 'Roll',
        price: 3200,
        taxRate: 12,
        hsnSac: '85444999',
        trackStock: true,
        stockQuantity: 3, // Triggers low stock alert!
        lowStockThreshold: 5,
      },
    }),
    prisma.product.create({
      data: {
        businessId: biz1.id,
        type: 'SERVICE',
        sku: 'NPT-TRN-05',
        name: 'On-Site Operator Training',
        unit: 'Day',
        price: 4500,
        taxRate: 18,
        hsnSac: '999293',
        trackStock: false,
      },
    }),
  ]);

  const fy = getIndianFinancialYear(new Date('2026-11-30T00:00:00Z'));
  const bizSnap = {
    name: biz1.name,
    legalName: biz1.legalName,
    gstin: '27AABCN4821F1Z8',
    phone: '+91 253 240 8890',
    email: 'accounts@nashiktraders.in',
    addressLine1: 'Plot 14, Ambad MIDC Industrial Area',
    city: 'Nashik',
    state: 'Maharashtra',
    stateCode: '27',
    pincode: '422010',
    bankName: 'HDFC Bank Ltd',
    bankAccountNumber: '50200048291033',
    bankIfsc: 'HDFC0000412',
    upiId: 'nashikprecision@hdfcbank',
  };

  // Invoice 1: Paid Intra-State (October)
  const calc1 = calculateInvoiceTotals({
    isGstInvoice: true,
    isIntraState: true,
    items: [
      {
        productId: p1.id,
        itemName: p1.name,
        hsnSac: p1.hsnSac,
        unit: p1.unit,
        quantity: 2,
        unitPrice: 8500,
        taxRate: 18,
      },
      {
        productId: p2.id,
        itemName: p2.name,
        hsnSac: p2.hsnSac,
        unit: p2.unit,
        quantity: 1,
        unitPrice: 12000,
        discountType: 'FLAT',
        discountValue: 1000,
        taxRate: 18,
      },
    ],
  });

  const inv1 = await prisma.invoice.create({
    data: {
      businessId: biz1.id,
      customerId: c1.id,
      createdById: owner.id,
      invoiceNumber: `NPT/${fy}/0001`,
      series: 'NPT',
      financialYear: fy,
      status: 'ISSUED',
      paymentStatus: 'PAID',
      issueDate: new Date('2026-10-12T00:00:00Z'),
      dueDate: new Date('2026-10-27T00:00:00Z'),
      placeOfSupplyCode: '27',
      placeOfSupplyName: 'Maharashtra',
      isGstInvoice: true,
      subtotal: calc1.subtotal,
      discountTotal: calc1.discountTotal,
      taxableTotal: calc1.taxableTotal,
      cgstTotal: calc1.cgstTotal,
      sgstTotal: calc1.sgstTotal,
      igstTotal: calc1.igstTotal,
      taxTotal: calc1.taxTotal,
      grandTotal: calc1.grandTotal,
      paidTotal: calc1.grandTotal,
      balanceDue: '0.00',
      businessSnapshotJson: bizSnap,
      customerSnapshotJson: {
        name: c1.name,
        companyName: c1.companyName,
        gstin: c1.gstin,
        phone: c1.phone,
        billingAddress: c1.billingAddress,
      },
      issuedAt: new Date('2026-10-12T10:00:00Z'),
      items: { create: calc1.items.map((it, idx) => ({ ...it, sortOrder: idx })) },
    },
  });

  const pay1 = await prisma.payment.create({
    data: {
      businessId: biz1.id,
      invoiceId: inv1.id,
      recordedById: owner.id,
      amount: calc1.grandTotal,
      paymentDate: new Date('2026-10-18T00:00:00Z'),
      method: 'BANK_TRANSFER',
      referenceNumber: 'NEFT2610189912',
    },
  });

  await prisma.receipt.create({
    data: {
      businessId: biz1.id,
      paymentId: pay1.id,
      receiptNumber: `RCP/${fy}/0001`,
      snapshotJson: { amount: calc1.grandTotal, invoiceNumber: inv1.invoiceNumber },
    },
  });

  // Invoice 2: Partial Inter-State (Karnataka -> IGST)
  const calc2 = calculateInvoiceTotals({
    isGstInvoice: true,
    isIntraState: false,
    items: [
      {
        productId: p1.id,
        itemName: p1.name,
        hsnSac: p1.hsnSac,
        unit: p1.unit,
        quantity: 4,
        unitPrice: 8500,
        discountType: 'PERCENT',
        discountValue: 5,
        taxRate: 18,
      },
    ],
  });

  const inv2 = await prisma.invoice.create({
    data: {
      businessId: biz1.id,
      customerId: c2.id,
      createdById: owner.id,
      invoiceNumber: `NPT/${fy}/0002`,
      series: 'NPT',
      financialYear: fy,
      status: 'ISSUED',
      paymentStatus: 'PARTIAL',
      issueDate: new Date('2026-11-10T00:00:00Z'),
      dueDate: new Date('2026-12-05T00:00:00Z'),
      placeOfSupplyCode: '29',
      placeOfSupplyName: 'Karnataka',
      isGstInvoice: true,
      subtotal: calc2.subtotal,
      discountTotal: calc2.discountTotal,
      taxableTotal: calc2.taxableTotal,
      cgstTotal: calc2.cgstTotal,
      sgstTotal: calc2.sgstTotal,
      igstTotal: calc2.igstTotal,
      taxTotal: calc2.taxTotal,
      grandTotal: calc2.grandTotal,
      paidTotal: '20000.00',
      balanceDue: (Number(calc2.grandTotal) - 20000).toFixed(2),
      businessSnapshotJson: bizSnap,
      customerSnapshotJson: {
        name: c2.name,
        companyName: c2.companyName,
        gstin: c2.gstin,
        phone: c2.phone,
        billingAddress: c2.billingAddress,
      },
      issuedAt: new Date('2026-11-10T11:30:00Z'),
      items: { create: calc2.items.map((it, idx) => ({ ...it, sortOrder: idx })) },
    },
  });

  const pay2 = await prisma.payment.create({
    data: {
      businessId: biz1.id,
      invoiceId: inv2.id,
      recordedById: staff.id,
      amount: '20000.00',
      paymentDate: new Date('2026-11-15T00:00:00Z'),
      method: 'UPI',
      referenceNumber: 'UPI44201928371',
    },
  });

  await prisma.receipt.create({
    data: {
      businessId: biz1.id,
      paymentId: pay2.id,
      receiptNumber: `RCP/${fy}/0002`,
      snapshotJson: { amount: '20000.00', invoiceNumber: inv2.invoiceNumber },
    },
  });

  // Invoice 3: Overdue Unpaid Intra-State
  const calc3 = calculateInvoiceTotals({
    isGstInvoice: true,
    isIntraState: true,
    items: [
      {
        productId: p3.id,
        itemName: p3.name,
        hsnSac: p3.hsnSac,
        unit: p3.unit,
        quantity: 5,
        unitPrice: 3200,
        taxRate: 12,
      },
      {
        productId: p4.id,
        itemName: p4.name,
        hsnSac: p4.hsnSac,
        unit: p4.unit,
        quantity: 2,
        unitPrice: 4500,
        taxRate: 18,
      },
    ],
  });

  await prisma.invoice.create({
    data: {
      businessId: biz1.id,
      customerId: c3.id,
      createdById: staff.id,
      invoiceNumber: `NPT/${fy}/0003`,
      series: 'NPT',
      financialYear: fy,
      status: 'ISSUED',
      paymentStatus: 'UNPAID',
      issueDate: new Date('2026-10-20T00:00:00Z'),
      dueDate: new Date('2026-11-05T00:00:00Z'), // Past due!
      placeOfSupplyCode: '27',
      placeOfSupplyName: 'Maharashtra',
      isGstInvoice: true,
      subtotal: calc3.subtotal,
      discountTotal: calc3.discountTotal,
      taxableTotal: calc3.taxableTotal,
      cgstTotal: calc3.cgstTotal,
      sgstTotal: calc3.sgstTotal,
      igstTotal: calc3.igstTotal,
      taxTotal: calc3.taxTotal,
      grandTotal: calc3.grandTotal,
      paidTotal: '0.00',
      balanceDue: calc3.grandTotal,
      businessSnapshotJson: bizSnap,
      customerSnapshotJson: {
        name: c3.name,
        companyName: c3.companyName,
        gstin: c3.gstin,
        phone: c3.phone,
        billingAddress: c3.billingAddress,
      },
      issuedAt: new Date('2026-10-20T09:00:00Z'),
      items: { create: calc3.items.map((it, idx) => ({ ...it, sortOrder: idx })) },
    },
  });

  // Invoice 4: Draft Invoice
  const calc4 = calculateInvoiceTotals({
    isGstInvoice: true,
    isIntraState: false,
    items: [
      {
        productId: p1.id,
        itemName: p1.name,
        hsnSac: p1.hsnSac,
        unit: p1.unit,
        quantity: 1,
        unitPrice: 8500,
        taxRate: 18,
      },
    ],
  });

  await prisma.invoice.create({
    data: {
      businessId: biz1.id,
      customerId: c4.id,
      createdById: owner.id,
      series: 'NPT',
      financialYear: fy,
      status: 'DRAFT',
      paymentStatus: 'UNPAID',
      issueDate: new Date('2026-11-30T00:00:00Z'),
      dueDate: new Date('2026-12-15T00:00:00Z'),
      placeOfSupplyCode: '24',
      placeOfSupplyName: 'Gujarat',
      isGstInvoice: true,
      subtotal: calc4.subtotal,
      discountTotal: calc4.discountTotal,
      taxableTotal: calc4.taxableTotal,
      cgstTotal: calc4.cgstTotal,
      sgstTotal: calc4.sgstTotal,
      igstTotal: calc4.igstTotal,
      taxTotal: calc4.taxTotal,
      grandTotal: calc4.grandTotal,
      balanceDue: calc4.grandTotal,
      items: { create: calc4.items.map((it, idx) => ({ ...it, sortOrder: idx })) },
    },
  });

  await prisma.invoiceSequence.createMany({
    data: [
      { businessId: biz1.id, financialYear: fy, series: 'NPT', nextNumber: 4 },
      { businessId: biz1.id, financialYear: fy, series: 'RCP', nextNumber: 3 },
    ],
  });

  await prisma.expense.create({
    data: {
      businessId: biz1.id,
      createdById: owner.id,
      category: 'Logistics & Courier',
      vendorName: 'BlueDart Express',
      amount: 1450,
      taxAmount: 261,
      expenseDate: new Date('2026-11-12T00:00:00Z'),
      method: 'UPI',
      reference: 'BD-88912',
    },
  });

  // Business 2: Kaveri Cloud Solutions (Tenant isolation demo)
  const biz2 = await prisma.business.create({
    data: {
      name: 'Kaveri Cloud Solutions',
      legalName: 'Kaveri Cloud Solutions LLP',
      slug: 'kaveri-cloud-solutions',
      ownerId: owner2.id,
      status: 'ACTIVE',
    },
  });

  await prisma.businessSettings.create({
    data: {
      businessId: biz2.id,
      gstEnabled: true,
      gstin: '29AABCK9912M1Z2',
      state: 'Karnataka',
      stateCode: '29',
      city: 'Bengaluru',
      invoicePrefix: 'KCS',
      invoiceTemplate: 'CLASSIC',
    },
  });

  await prisma.businessMembership.create({
    data: { userId: owner2.id, businessId: biz2.id, roleId: ownerRole.id, status: 'ACTIVE' },
  });

  const kCust = await prisma.customer.create({
    data: {
      businessId: biz2.id,
      name: 'Vikram Hegde',
      companyName: 'Mysore Silks Online',
      state: 'Karnataka',
      stateCode: '29',
    },
  });

  const kCalc = calculateInvoiceTotals({
    isGstInvoice: true,
    isIntraState: true,
    items: [{ itemName: 'Cloud Migration Package', quantity: 1, unitPrice: 25000, taxRate: 18 }],
  });

  await prisma.invoice.create({
    data: {
      businessId: biz2.id,
      customerId: kCust.id,
      createdById: owner2.id,
      invoiceNumber: `KCS/${fy}/0001`,
      series: 'KCS',
      financialYear: fy,
      status: 'ISSUED',
      paymentStatus: 'UNPAID',
      issueDate: new Date('2026-11-22T00:00:00Z'),
      dueDate: new Date('2026-12-07T00:00:00Z'),
      placeOfSupplyCode: '29',
      placeOfSupplyName: 'Karnataka',
      isGstInvoice: true,
      subtotal: kCalc.subtotal,
      discountTotal: kCalc.discountTotal,
      taxableTotal: kCalc.taxableTotal,
      cgstTotal: kCalc.cgstTotal,
      sgstTotal: kCalc.sgstTotal,
      igstTotal: kCalc.igstTotal,
      taxTotal: kCalc.taxTotal,
      grandTotal: kCalc.grandTotal,
      balanceDue: kCalc.grandTotal,
      issuedAt: new Date('2026-11-22T12:00:00Z'),
      items: { create: kCalc.items.map((it, idx) => ({ ...it, sortOrder: idx })) },
    },
  });

  await prisma.invoiceSequence.create({
    data: { businessId: biz2.id, financialYear: fy, series: 'KCS', nextNumber: 2 },
  });

  // Support Tickets, Governance Access Request, Announcement, Failed Outbox Job
  await prisma.supportTicket.create({
    data: {
      ticketNumber: 'TKT-104821',
      businessId: biz1.id,
      createdByUserId: owner.id,
      subject: 'Need help configuring custom invoice series for April FY',
      description:
        'Can we confirm whether changing our invoice prefix from NPT to NPT27 preserves past issued invoice PDFs?',
      category: 'BILLING',
      priority: 'MEDIUM',
      status: 'OPEN',
      messages: {
        create: {
          senderUserId: owner.id,
          senderRole: 'USER',
          body: 'Can we confirm whether changing our invoice prefix from NPT to NPT27 preserves past issued invoice PDFs?',
        },
      },
    },
  });

  await prisma.accessRequest.create({
    data: {
      type: 'SENSITIVE_SUPPORT_ACCESS',
      businessId: biz1.id,
      requestedByAdminId: admin.id,
      reason: 'Verify reported GST split on ticket TKT-104821 with customer permission.',
      durationMinutes: 60,
      status: 'PENDING',
    },
  });

  await prisma.announcement.create({
    data: {
      title: 'FY 2026-27 GST Invoice Series Ready',
      body: 'Viora Bills automatically segments invoice sequences by Indian Financial Year (April–March) with immutable snapshots.',
      severity: 'INFO',
      targetScope: 'ALL_USERS',
      createdById: superAdmin.id,
    },
  });

  await prisma.outboxJob.create({
    data: {
      jobType: 'NOTIFICATION_EMAIL',
      status: 'FAILED',
      attempts: 1,
      lastError: 'Simulated SMTP connection timeout during maintenance window',
      payloadJson: {
        to: 'accounts@godavarilogistics.in',
        subject: 'Invoice Reminder NPT/2026-27/0003',
        text: 'Friendly reminder regarding overdue balance.',
      },
    },
  });

  await prisma.auditEvent.createMany({
    data: [
      {
        actorUserId: owner.id,
        actorEmail: owner.email,
        actorRole: 'USER',
        businessId: biz1.id,
        action: 'BUSINESS_CREATED',
        resourceType: 'Business',
        resourceId: biz1.id,
      },
      {
        actorUserId: admin.id,
        actorEmail: admin.email,
        actorRole: 'ADMIN',
        businessId: biz1.id,
        action: 'ACCESS_REQUEST_SENSITIVE_SUPPORT_ACCESS_SUBMITTED',
        resourceType: 'AccessRequest',
      },
    ],
  });

  console.log('Seed complete! Demo accounts:');
  console.log('  Business Owner : owner@nashiktraders.in / VioraUser@123');
  console.log('  Billing Staff  : billing@nashiktraders.in / VioraUser@123');
  console.log('  Tenant 2 Owner : owner@kaverisolutions.in / VioraUser@123');
  console.log('  Platform Admin : admin@viorabills.in / VioraAdmin@123 (MFA enforced on login)');
  console.log('  Super Admin    : superadmin@viorabills.in / VioraSuper@123 (MFA enforced on login)');
}

import { fileURLToPath } from 'node:url';

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  seedDatabase(defaultPrisma)
    .catch((err) => {
      console.error(err);
      process.exit(1);
    })
    .finally(async () => {
      await defaultPrisma.$disconnect();
    });
}
