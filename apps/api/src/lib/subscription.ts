import type { Prisma, PrismaClient } from '@prisma/client';
import { FREE_DAILY_BILL_LIMIT } from '@viora/shared';
import { prisma } from './prisma.js';

export const SUBSCRIPTION_CONFIG_KEY = 'subscription_config';

export interface SubscriptionConfig {
  planName: string;
  priceInr: string;
  durationDays: number;
  upiId: string | null;
  qrStorageKey: string | null;
}

export const DEFAULT_SUBSCRIPTION_CONFIG: SubscriptionConfig = {
  planName: 'Viora Pro',
  priceInr: '499.00',
  durationDays: 30,
  upiId: null,
  qrStorageKey: null,
};

type DbClient = PrismaClient | Prisma.TransactionClient;

export async function getSubscriptionConfig(db: DbClient = prisma): Promise<SubscriptionConfig> {
  const row = await db.platformSetting.findUnique({
    where: { key: SUBSCRIPTION_CONFIG_KEY },
  });
  const raw = (row?.valueJson as Partial<SubscriptionConfig> | undefined) ?? {};
  return {
    planName: typeof raw.planName === 'string' && raw.planName.trim() ? raw.planName : DEFAULT_SUBSCRIPTION_CONFIG.planName,
    priceInr:
      typeof raw.priceInr === 'string' && Number(raw.priceInr) > 0
        ? Number(raw.priceInr).toFixed(2)
        : DEFAULT_SUBSCRIPTION_CONFIG.priceInr,
    durationDays:
      typeof raw.durationDays === 'number' && raw.durationDays >= 1
        ? Math.floor(raw.durationDays)
        : DEFAULT_SUBSCRIPTION_CONFIG.durationDays,
    upiId: typeof raw.upiId === 'string' && raw.upiId.trim() ? raw.upiId.trim() : null,
    qrStorageKey:
      typeof raw.qrStorageKey === 'string' && raw.qrStorageKey.trim() ? raw.qrStorageKey.trim() : null,
  };
}

/**
 * Returns the UTC Date corresponding to 00:00:00.000 Asia/Kolkata (UTC+05:30) for the given instant.
 */
export function getIstDayStart(now: Date = new Date()): Date {
  const istOffsetMs = 330 * 60 * 1000;
  const istTime = new Date(now.getTime() + istOffsetMs);
  const istMidnightUtcMs =
    Date.UTC(istTime.getUTCFullYear(), istTime.getUTCMonth(), istTime.getUTCDate(), 0, 0, 0, 0) -
    istOffsetMs;
  return new Date(istMidnightUtcMs);
}

export function resolveEffectivePlan(business: {
  subscriptionPlan: 'FREE' | 'PAID';
  subscriptionExpiresAt: Date | null;
}, now: Date = new Date()): 'FREE' | 'PAID' {
  if (
    business.subscriptionPlan === 'PAID' &&
    (!business.subscriptionExpiresAt || business.subscriptionExpiresAt > now)
  ) {
    return 'PAID';
  }
  return 'FREE';
}

export async function countBillsIssuedToday(
  db: DbClient,
  businessId: string,
  now: Date = new Date(),
): Promise<number> {
  const dayStart = getIstDayStart(now);
  return db.invoice.count({
    where: {
      businessId,
      issuedAt: { gte: dayStart },
    },
  });
}

export async function getBusinessSubscriptionStatus(businessId: string) {
  const business = await prisma.business.findUniqueOrThrow({
    where: { id: businessId },
    select: {
      id: true,
      subscriptionPlan: true,
      subscriptionExpiresAt: true,
    },
  });
  const effectivePlan = resolveEffectivePlan(business);
  const issuedToday = await countBillsIssuedToday(prisma, businessId);
  return {
    plan: effectivePlan,
    expiresAt: business.subscriptionExpiresAt,
    issuedToday,
    dailyLimit: effectivePlan === 'PAID' ? null : FREE_DAILY_BILL_LIMIT,
    remainingToday:
      effectivePlan === 'PAID' ? null : Math.max(0, FREE_DAILY_BILL_LIMIT - issuedToday),
  };
}
