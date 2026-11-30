import type { NextFunction, Request, Response } from 'express';
import {
  BUSINESS_ROLE_PERMISSIONS,
  PLATFORM_ROLE_PERMISSIONS,
  hasPermission,
  type BusinessRoleCode,
  type PermissionCode,
  type PlatformRoleType,
} from '@viora/shared';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { sha256 } from '../lib/crypto.js';
import { AppError } from './errorHandler.js';

export const SESSION_COOKIE_NAME = 'viora_session';

export interface AuthContext {
  sessionId: string;
  userId: string;
  email: string;
  name: string;
  platformRole: PlatformRoleType;
  mfaEnabled: boolean;
  mfaVerifiedAt: Date | null;
  lastReauthAt: Date | null;
  csrfToken: string;
  activeBusinessId: string | null;
  activeBusinessStatus: 'ACTIVE' | 'SUSPENDED' | 'CLOSED' | null;
  businessRoleCode: BusinessRoleCode | null;
  permissions: readonly string[];
  businesses: Array<{
    businessId: string;
    businessName: string;
    status: 'ACTIVE' | 'SUSPENDED' | 'CLOSED';
    roleCode: BusinessRoleCode;
  }>;
}

declare module 'express-serve-static-core' {
  interface Request {
    auth?: AuthContext;
  }
}

export async function authenticateSession(req: Request, _res: Response, next: NextFunction) {
  try {
    const rawCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    if (!rawCookie) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
    }

    const tokenHash = sha256(rawCookie);
    const session = await prisma.session.findUnique({
      where: { tokenHash },
      include: {
        user: {
          include: {
            memberships: {
              where: { status: 'ACTIVE' },
              include: {
                role: true,
                business: true,
              },
            },
          },
        },
      },
    });

    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      throw new AppError(401, 'SESSION_EXPIRED', 'Session expired or revoked. Please log in again.');
    }

    if (session.user.status === 'DISABLED') {
      throw new AppError(403, 'ACCOUNT_DISABLED', 'Your account has been disabled');
    }
    if (session.user.status === 'PENDING_VERIFICATION') {
      throw new AppError(403, 'EMAIL_NOT_VERIFIED', 'Please verify your email address first');
    }

    const activeMemberships = session.user.memberships.map((m) => ({
      businessId: m.businessId,
      businessName: m.business.name,
      status: m.business.status,
      roleCode: m.role.code as BusinessRoleCode,
    }));

    const matchedMembership =
      activeMemberships.find((m) => m.businessId === session.activeBusinessId) ??
      activeMemberships[0] ??
      null;

    const platformPerms =
      PLATFORM_ROLE_PERMISSIONS[session.user.platformRole as PlatformRoleType] ?? [];
    const businessPerms = matchedMembership
      ? BUSINESS_ROLE_PERMISSIONS[matchedMembership.roleCode] ?? []
      : [];

    req.auth = {
      sessionId: session.id,
      userId: session.user.id,
      email: session.user.email,
      name: session.user.name,
      platformRole: session.user.platformRole as PlatformRoleType,
      mfaEnabled: session.user.mfaEnabled,
      mfaVerifiedAt: session.mfaVerifiedAt,
      lastReauthAt: session.lastReauthAt,
      csrfToken: session.csrfToken,
      activeBusinessId: matchedMembership?.businessId ?? null,
      activeBusinessStatus: matchedMembership?.status ?? null,
      businessRoleCode: matchedMembership?.roleCode ?? null,
      permissions: [...platformPerms, ...businessPerms],
      businesses: activeMemberships,
    };

    next();
  } catch (err) {
    next(err);
  }
}

export function verifyCsrf(req: Request, _res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return next();
  }
  const csrfHeader = req.header('x-csrf-token');
  if (!req.auth || !csrfHeader || csrfHeader !== req.auth.csrfToken) {
    return next(new AppError(403, 'CSRF_INVALID', 'Invalid or missing CSRF token'));
  }
  return next();
}

export function isMfaVerificationPending(auth: AuthContext): boolean {
  if (!env.ENABLE_MFA) return false;
  const isPrivileged = auth.platformRole === 'ADMIN' || auth.platformRole === 'SUPER_ADMIN';
  if (isPrivileged && !auth.mfaVerifiedAt) return true;
  if (auth.mfaEnabled && !auth.mfaVerifiedAt) return true;
  return false;
}

export function requireMfaVerified(req: Request, _res: Response, next: NextFunction) {
  if (!req.auth) {
    return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
  }
  if (isMfaVerificationPending(req.auth)) {
    return next(new AppError(403, 'MFA_REQUIRED', 'MFA verification is required'));
  }
  return next();
}

export function requirePortal(allowedRoles: PlatformRoleType[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth) {
      return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
    }
    if (!allowedRoles.includes(req.auth.platformRole)) {
      return next(new AppError(403, 'FORBIDDEN', 'You do not have access to this portal'));
    }
    if (isMfaVerificationPending(req.auth)) {
      return next(
        new AppError(403, 'MFA_REQUIRED', 'MFA verification is required for privileged portals'),
      );
    }
    return next();
  };
}

export function requireActiveBusiness(req: Request, _res: Response, next: NextFunction) {
  if (!req.auth) {
    return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
  }
  if (isMfaVerificationPending(req.auth)) {
    return next(new AppError(403, 'MFA_REQUIRED', 'MFA verification is required'));
  }
  if (!req.auth.activeBusinessId) {
    return next(
      new AppError(403, 'ONBOARDING_REQUIRED', 'Create or join a business workspace first'),
    );
  }
  if (req.auth.activeBusinessStatus === 'SUSPENDED') {
    return next(
      new AppError(
        403,
        'BUSINESS_SUSPENDED',
        'This business account is currently suspended. Contact Viora support.',
      ),
    );
  }
  if (req.auth.activeBusinessStatus === 'CLOSED') {
    return next(new AppError(403, 'BUSINESS_CLOSED', 'This business account has been closed.'));
  }
  return next();
}

export function requirePermission(permission: PermissionCode) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.auth || !hasPermission(req.auth.permissions, permission)) {
      return next(
        new AppError(403, 'INSUFFICIENT_PERMISSIONS', `Missing permission: ${permission}`),
      );
    }
    return next();
  };
}

export function requireRecentReauth(req: Request, _res: Response, next: NextFunction) {
  if (!req.auth) {
    return next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
  }
  const fifteenMinsAgo = Date.now() - 15 * 60 * 1000;
  if (!req.auth.lastReauthAt || req.auth.lastReauthAt.getTime() < fifteenMinsAgo) {
    return next(
      new AppError(
        428,
        'REAUTH_REQUIRED',
        'Recent password or MFA re-authentication is required for this sensitive action',
      ),
    );
  }
  return next();
}
