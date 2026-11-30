import type { PlatformRole, Prisma, PrismaClient } from '@prisma/client';

type DbClient = PrismaClient | Prisma.TransactionClient;

export interface AuditInput {
  actorUserId?: string | null;
  actorEmail?: string | null;
  actorRole?: PlatformRole | null;
  businessId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  ipAddress?: string | null;
  requestId?: string | null;
  metadata?: Record<string, unknown>;
}

export async function recordAuditEvent(db: DbClient, input: AuditInput): Promise<void> {
  await db.auditEvent.create({
    data: {
      actorUserId: input.actorUserId ?? null,
      actorEmail: input.actorEmail ?? null,
      actorRole: input.actorRole ?? null,
      businessId: input.businessId ?? null,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId ?? null,
      ipAddress: input.ipAddress ?? null,
      requestId: input.requestId ?? null,
      metadataJson: (input.metadata ?? {}) as Prisma.InputJsonValue,
    },
  });
}
