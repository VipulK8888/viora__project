import {
  BUSINESS_ROLE_PERMISSIONS,
  PLATFORM_ROLE_PERMISSIONS,
  PERMISSIONS,
} from '@viora/shared';
import { prisma } from './prisma.js';

let bootstrapPromise: Promise<void> | null = null;

export async function ensureBaseRolesAndSettings(): Promise<void> {
  if (!bootstrapPromise) {
    bootstrapPromise = (async () => {
      const [roleCount, ownerRole] = await Promise.all([
        prisma.role.count(),
        prisma.role.findUnique({ where: { code: 'OWNER' } }),
      ]);
      if (roleCount < 7 || !ownerRole) {
        const permissionEntries = Object.values(PERMISSIONS).map((code) => ({
        code,
        module: code.split(':')[0] || 'core',
        description: `Permission: ${code}`,
      }));

      for (const p of permissionEntries) {
        await prisma.permission.upsert({
          where: { code: p.code },
          create: p,
          update: {},
        });
      }

      const allPerms = await prisma.permission.findMany();
      const permIdByCode = new Map(allPerms.map((p) => [p.code, p.id]));

      const defs: Array<{
        code: string;
        name: string;
        scope: 'BUSINESS' | 'PLATFORM';
        perms: readonly string[];
      }> = [
        { code: 'OWNER', name: 'Business Owner', scope: 'BUSINESS', perms: BUSINESS_ROLE_PERMISSIONS.OWNER },
        { code: 'MANAGER', name: 'Business Manager', scope: 'BUSINESS', perms: BUSINESS_ROLE_PERMISSIONS.MANAGER },
        { code: 'BILLING_STAFF', name: 'Billing Executive', scope: 'BUSINESS', perms: BUSINESS_ROLE_PERMISSIONS.BILLING_STAFF },
        { code: 'ACCOUNTANT', name: 'Accountant', scope: 'BUSINESS', perms: BUSINESS_ROLE_PERMISSIONS.ACCOUNTANT },
        { code: 'VIEWER', name: 'Read-Only Viewer', scope: 'BUSINESS', perms: BUSINESS_ROLE_PERMISSIONS.VIEWER },
        { code: 'ADMIN', name: 'Platform Operations Admin', scope: 'PLATFORM', perms: PLATFORM_ROLE_PERMISSIONS.ADMIN },
        { code: 'SUPER_ADMIN', name: 'Super Admin', scope: 'PLATFORM', perms: PLATFORM_ROLE_PERMISSIONS.SUPER_ADMIN },
      ];

      for (const def of defs) {
        const role = await prisma.role.upsert({
          where: { code: def.code },
          create: { code: def.code, name: def.name, scope: def.scope },
          update: {},
        });
        const links = def.perms
          .map((code) => permIdByCode.get(code))
          .filter((id): id is string => Boolean(id))
          .map((permissionId) => ({ roleId: role.id, permissionId }));
        if (links.length) {
          await prisma.rolePermission.createMany({ data: links, skipDuplicates: true });
        }
      }
      }

      await prisma.platformSetting.upsert({
        where: { key: 'feature_flags' },
        create: {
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
        update: {},
      });

      await prisma.platformSetting.upsert({
        where: { key: 'subscription_config' },
        create: {
          key: 'subscription_config',
          description: 'Subscription plan pricing and payment QR configuration (Super Admin only)',
          valueJson: {
            planName: 'Viora Pro',
            priceInr: '499.00',
            durationDays: 30,
            upiId: null,
            qrStorageKey: null,
          },
        },
        update: {},
      });
    })().catch((err) => {
      bootstrapPromise = null;
      throw err;
    });
  }
  return bootstrapPromise;
}
