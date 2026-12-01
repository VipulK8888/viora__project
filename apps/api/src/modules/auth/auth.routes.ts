import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import {
  forgotPasswordByBirthdaySchema,
  loginSchema,
  passwordSchema,
  registerSchema,
  verifyBirthdaySchema,
} from '@viora/shared';
import { env, shouldExposeOutboxPreviewToken } from '../../config/env.js';
import { prisma } from '../../lib/prisma.js';
import { ensureBaseRolesAndSettings } from '../../lib/bootstrap.js';
import {
  checkSupabaseEmailConfirmedByLogin,
  isSupabaseAuthEnabled,
  resendSupabaseVerificationEmail,
  signUpWithSupabase,
  syncSupabasePassword,
  verifySupabaseEmailToken,
} from '../../lib/supabase.js';
import {
  decryptSecret,
  encryptSecret,
  generateTotpSetup,
  hashPassword,
  randomToken,
  sha256,
  verifyPassword,
  verifyTotpCode,
} from '../../lib/crypto.js';
import { recordAuditEvent } from '../../lib/audit.js';
import { enqueueOutboxJob, processPendingOutboxJobs } from '../../lib/outbox.js';
import {
  SESSION_COOKIE_NAME,
  authenticateSession,
  requireMfaVerified,
  requireRecentReauth,
  verifyCsrf,
} from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';

export const authRouter = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.NODE_ENV === 'test' ? 500 : 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many authentication attempts. Please wait a few minutes.',
    },
  },
});

function setSessionCookie(res: import('express').Response, rawToken: string, expiresAt: Date) {
  res.cookie(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.COOKIE_SECURE,
    expires: expiresAt,
    path: '/',
  });
}

async function createUserSession(params: {
  userId: string;
  activeBusinessId: string | null;
  mfaVerifiedAt: Date | null;
  ipAddress: string;
  userAgent?: string;
}) {
  const rawToken = randomToken(32);
  const tokenHash = sha256(rawToken);
  const csrfToken = randomToken(24);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const session = await prisma.session.create({
    data: {
      userId: params.userId,
      tokenHash,
      csrfToken,
      activeBusinessId: params.activeBusinessId,
      mfaVerifiedAt: params.mfaVerifiedAt,
      lastReauthAt: params.mfaVerifiedAt,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent?.slice(0, 300) ?? null,
      expiresAt,
    },
  });

  return { session, rawToken, csrfToken, expiresAt };
}

// Public config for UI (no secrets)
let cachedFlags: { value: Record<string, unknown>; expiresAt: number } | null = null;

export function invalidateFeatureFlagsCache() {
  cachedFlags = null;
}

async function getCachedFeatureFlags(): Promise<Record<string, unknown>> {
  const now = Date.now();
  if (cachedFlags && cachedFlags.expiresAt > now) {
    return cachedFlags.value;
  }
  await ensureBaseRolesAndSettings();
  const flagsSetting = await prisma.platformSetting.findUnique({
    where: { key: 'feature_flags' },
  });
  const value = (flagsSetting?.valueJson as Record<string, unknown> | undefined) ?? {};
  cachedFlags = { value, expiresAt: now + 30_000 };
  return value;
}

authRouter.get('/public-config', async (_req, res, next) => {
  try {
    const flags = await getCachedFeatureFlags();
    res.json({
      enableDemoQuickfill: env.ENABLE_DEMO_QUICKFILL,
      enableMfa: env.ENABLE_MFA,
      supabaseAuthEnabled: isSupabaseAuthEnabled(),
      enablePublicRegistration: flags.enablePublicRegistration !== false,
      maintenanceMode: flags.maintenanceMode === true,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/register', authLimiter, async (req, res, next) => {
  try {
    const input = registerSchema.parse(req.body);

    const flagsSetting = await prisma.platformSetting.findUnique({
      where: { key: 'feature_flags' },
    });
    const flags = (flagsSetting?.valueJson as Record<string, unknown> | undefined) ?? {};
    if (flags.enablePublicRegistration === false) {
      throw new AppError(403, 'REGISTRATION_DISABLED', 'Public registration is currently paused.');
    }

    const existing = await prisma.user.findUnique({ where: { email: input.email } });
    if (existing) {
      throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
    }

    const useSupabase = isSupabaseAuthEnabled();
    let supabaseUserId: string | null = null;
    let supabaseEmailConfirmed = false;

    if (useSupabase) {
      const sb = await signUpWithSupabase({
        email: input.email,
        password: input.password,
        name: input.name,
        birthday: input.birthday,
        phone: input.phone,
      });
      supabaseUserId = sb.supabaseUserId;
      supabaseEmailConfirmed = sb.emailConfirmed;
    }

    const verifyToken = useSupabase ? null : randomToken(24);
    const verifyHash = verifyToken ? sha256(verifyToken) : null;
    const passwordHash = await hashPassword(input.password);
    const expiresAt = verifyToken ? new Date(Date.now() + 24 * 60 * 60 * 1000) : null;
    const isActive = useSupabase && supabaseEmailConfirmed;

    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          name: input.name,
          email: input.email,
          phone: input.phone ?? null,
          birthday: input.birthday,
          supabaseUserId,
          passwordHash,
          platformRole: 'USER',
          status: isActive ? 'ACTIVE' : 'PENDING_VERIFICATION',
          emailVerifiedAt: isActive ? new Date() : null,
          emailVerifyTokenHash: verifyHash,
          emailVerifyExpiresAt: expiresAt,
        },
      });

      if (!useSupabase && verifyToken) {
        const verifyLink = `${env.APP_ORIGIN}/verify-email?token=${verifyToken}`;
        await enqueueOutboxJob(tx, 'EMAIL_VERIFICATION', {
          to: created.email,
          subject: 'Verify your Viora Bills email address',
          text: `Welcome to Viora Bills, ${created.name}! Verify your account using this link: ${verifyLink}`,
          verifyToken: env.NODE_ENV !== 'production' ? verifyToken : undefined,
        });
      }

      await recordAuditEvent(tx, {
        actorUserId: created.id,
        actorEmail: created.email,
        actorRole: 'USER',
        action: 'USER_REGISTERED',
        resourceType: 'User',
        resourceId: created.id,
        ipAddress: req.clientIp,
        requestId: req.requestId,
        metadata: { verificationProvider: useSupabase ? 'supabase' : 'outbox' },
      });

      return created;
    });

    if (!useSupabase) {
      await processPendingOutboxJobs(5);
    }

    res.status(201).json({
      message: isActive
        ? 'Account created. You may now sign in.'
        : useSupabase
          ? 'Account created. Please check your inbox for the Supabase email verification link before signing in.'
          : 'Account created. Please verify your email address to continue.',
      email: user.email,
      verificationProvider: useSupabase ? 'supabase' : 'outbox',
      ...(verifyToken && shouldExposeOutboxPreviewToken() ? { devVerifyToken: verifyToken } : {}),
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/verify-email', authLimiter, async (req, res, next) => {
  try {
    const payload = z
      .object({
        token: z.string().min(10).optional(),
        accessToken: z.string().min(10).optional(),
        tokenHash: z.string().min(10).optional(),
        type: z.string().optional(),
      })
      .parse(req.body);

    let user: Awaited<ReturnType<typeof prisma.user.findFirst>> = null;
    let verifiedSupabaseId: string | null = null;

    if (payload.accessToken || payload.tokenHash) {
      if (!isSupabaseAuthEnabled()) {
        throw new AppError(400, 'SUPABASE_NOT_CONFIGURED', 'Supabase authentication is not configured');
      }
      const sbUser = await verifySupabaseEmailToken({
        accessToken: payload.accessToken,
        tokenHash: payload.tokenHash,
        type: payload.type,
      });
      verifiedSupabaseId = sbUser.supabaseUserId;
      user = await prisma.user.findFirst({
        where: {
          OR: [{ supabaseUserId: sbUser.supabaseUserId }, { email: sbUser.email }],
        },
      });
      if (!user) {
        throw new AppError(404, 'USER_NOT_FOUND', 'No Viora Bills account matches this verified email.');
      }
    } else if (payload.token) {
      const tokenHash = sha256(payload.token);
      user = await prisma.user.findFirst({
        where: { emailVerifyTokenHash: tokenHash },
      });

      if (!user || !user.emailVerifyExpiresAt || user.emailVerifyExpiresAt < new Date()) {
        throw new AppError(400, 'INVALID_TOKEN', 'Verification link is invalid or expired.');
      }
    } else {
      throw new AppError(400, 'INVALID_TOKEN', 'Verification token is required.');
    }

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user!.id },
        data: {
          status: 'ACTIVE',
          emailVerifiedAt: user!.emailVerifiedAt ?? new Date(),
          ...(verifiedSupabaseId && !user!.supabaseUserId ? { supabaseUserId: verifiedSupabaseId } : {}),
          emailVerifyTokenHash: null,
          emailVerifyExpiresAt: null,
        },
      });

      await recordAuditEvent(tx, {
        actorUserId: user!.id,
        actorEmail: user!.email,
        actorRole: user!.platformRole,
        action: 'EMAIL_VERIFIED',
        resourceType: 'User',
        resourceId: user!.id,
        ipAddress: req.clientIp,
        requestId: req.requestId,
      });
    });

    res.json({ message: 'Email verified successfully. You may now sign in.' });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/resend-verification', authLimiter, async (req, res, next) => {
  try {
    const { email } = z.object({ email: z.string().trim().toLowerCase().email() }).parse(req.body);
    const user = await prisma.user.findUnique({ where: { email } });
    let devToken: string | undefined;

    if (user && user.status === 'PENDING_VERIFICATION') {
      if (isSupabaseAuthEnabled() && user.supabaseUserId) {
        await resendSupabaseVerificationEmail(user.email);
      } else {
        const verifyToken = randomToken(24);
        devToken = verifyToken;
        await prisma.user.update({
          where: { id: user.id },
          data: {
            emailVerifyTokenHash: sha256(verifyToken),
            emailVerifyExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
          },
        });
        await enqueueOutboxJob(prisma, 'EMAIL_VERIFICATION', {
          to: user.email,
          subject: 'Viora Bills — Email Verification',
          text: `Verify your account: ${env.APP_ORIGIN}/verify-email?token=${verifyToken}`,
        });
        await processPendingOutboxJobs(5);
      }
    }

    res.json({
      message: isSupabaseAuthEnabled()
        ? 'If the account requires verification, Supabase has re-sent the verification email.'
        : 'If the account requires verification, a new link has been queued.',
      ...(shouldExposeOutboxPreviewToken() && devToken ? { devVerifyToken: devToken } : {}),
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', authLimiter, async (req, res, next) => {
  try {
    const input = loginSchema.parse(req.body);

    const user = await prisma.user.findUnique({
      where: { email: input.email },
      include: {
        memberships: {
          where: { status: 'ACTIVE' },
          orderBy: { createdAt: 'asc' },
          include: { business: true, role: true },
        },
      },
    });

    if (!user || !(await verifyPassword(user.passwordHash, input.password))) {
      await recordAuditEvent(prisma, {
        actorEmail: input.email,
        action: 'LOGIN_FAILED',
        resourceType: 'User',
        ipAddress: req.clientIp,
        requestId: req.requestId,
      });
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    if (user.status === 'PENDING_VERIFICATION') {
      if (isSupabaseAuthEnabled() && user.supabaseUserId) {
        const sbCheck = await checkSupabaseEmailConfirmedByLogin(input.email, input.password);
        if (sbCheck?.emailConfirmed) {
          await prisma.user.update({
            where: { id: user.id },
            data: {
              status: 'ACTIVE',
              emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
              emailVerifyTokenHash: null,
              emailVerifyExpiresAt: null,
            },
          });
          user.status = 'ACTIVE';
        }
      }
      if (user.status === 'PENDING_VERIFICATION') {
        throw new AppError(
          403,
          'EMAIL_NOT_VERIFIED',
          'Please verify your email address before signing in.',
        );
      }
    }
    if (user.status === 'DISABLED') {
      throw new AppError(403, 'ACCOUNT_DISABLED', 'Your user account has been disabled.');
    }

    const isPrivileged = user.platformRole === 'ADMIN' || user.platformRole === 'SUPER_ADMIN';
    let mfaVerifiedAt: Date | null = isPrivileged && !env.ENABLE_MFA ? new Date() : null;
    let mfaRequired = false;
    let mfaSetupRequired = false;

    if (env.ENABLE_MFA) {
      if (user.mfaEnabled && user.mfaSecretEncrypted) {
        if (input.mfaCode) {
          const secret = decryptSecret(user.mfaSecretEncrypted);
          if (!verifyTotpCode(secret, input.mfaCode)) {
            await recordAuditEvent(prisma, {
              actorUserId: user.id,
              actorEmail: user.email,
              actorRole: user.platformRole,
              action: 'LOGIN_MFA_FAILED',
              resourceType: 'User',
              resourceId: user.id,
              ipAddress: req.clientIp,
              requestId: req.requestId,
            });
            throw new AppError(401, 'INVALID_MFA_CODE', 'Invalid 6-digit authenticator code');
          }
          mfaVerifiedAt = new Date();
        } else {
          mfaRequired = true;
        }
      } else if (isPrivileged) {
        mfaRequired = true;
        mfaSetupRequired = true;
      }
    }

    const defaultBusinessId = user.memberships[0]?.businessId ?? null;
    const { rawToken, csrfToken, expiresAt } = await createUserSession({
      userId: user.id,
      activeBusinessId: defaultBusinessId,
      mfaVerifiedAt,
      ipAddress: req.clientIp,
      userAgent: req.header('user-agent'),
    });

    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    await recordAuditEvent(prisma, {
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: user.platformRole,
      businessId: defaultBusinessId,
      action: mfaRequired ? 'LOGIN_MFA_PENDING' : 'LOGIN_SUCCEEDED',
      resourceType: 'Session',
      ipAddress: req.clientIp,
      requestId: req.requestId,
    });

    setSessionCookie(res, rawToken, expiresAt);

    res.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        platformRole: user.platformRole,
        mfaEnabled: user.mfaEnabled,
      },
      csrfToken,
      mfaRequired,
      mfaSetupRequired,
    });
  } catch (err) {
    next(err);
  }
});

// Auth-protected MFA endpoints (using raw session check so MFA-pending users can complete initial enrollment/verification)
async function getSessionFromCookie(req: import('express').Request) {
  const rawCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  if (!rawCookie) throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
  const session = await prisma.session.findUnique({
    where: { tokenHash: sha256(rawCookie) },
    include: { user: true },
  });
  if (!session || session.revokedAt || session.expiresAt < new Date()) {
    throw new AppError(401, 'SESSION_EXPIRED', 'Session expired');
  }
  if (session.user.status === 'DISABLED') {
    throw new AppError(403, 'ACCOUNT_DISABLED', 'Your account has been disabled');
  }
  if (session.user.status === 'PENDING_VERIFICATION') {
    throw new AppError(403, 'EMAIL_NOT_VERIFIED', 'Please verify your email address first');
  }
  return session;
}

// Initial MFA enrollment only — NEVER returns an already-enrolled secret
authRouter.post('/mfa/setup', authLimiter, async (req, res, next) => {
  try {
    const session = await getSessionFromCookie(req);
    const csrfHeader = req.header('x-csrf-token');
    if (!csrfHeader || csrfHeader !== session.csrfToken) {
      throw new AppError(403, 'CSRF_INVALID', 'Invalid CSRF token');
    }
    if (session.user.mfaEnabled) {
      throw new AppError(
        403,
        'MFA_ALREADY_ENABLED',
        'MFA is already enabled on this account. Use authenticated re-enrollment to rotate your authenticator.',
      );
    }

    const setup = await generateTotpSetup(session.user.email);
    await prisma.user.update({
      where: { id: session.userId },
      data: { mfaSecretEncrypted: encryptSecret(setup.secretBase32) },
    });

    res.json({
      secretBase32: setup.secretBase32,
      qrDataUrl: setup.qrDataUrl,
      otpauthUri: setup.uri,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/mfa/enable', authLimiter, async (req, res, next) => {
  try {
    const session = await getSessionFromCookie(req);
    const csrfHeader = req.header('x-csrf-token');
    if (!csrfHeader || csrfHeader !== session.csrfToken) {
      throw new AppError(403, 'CSRF_INVALID', 'Invalid CSRF token');
    }
    if (session.user.mfaEnabled) {
      throw new AppError(403, 'MFA_ALREADY_ENABLED', 'MFA is already enabled on this account');
    }

    const { code } = z.object({ code: z.string().trim().min(6).max(8) }).parse(req.body);
    if (!session.user.mfaSecretEncrypted) {
      throw new AppError(400, 'MFA_NOT_INITIALIZED', 'Run MFA setup first');
    }
    const secret = decryptSecret(session.user.mfaSecretEncrypted);
    if (!verifyTotpCode(secret, code)) {
      throw new AppError(400, 'INVALID_MFA_CODE', 'Invalid authenticator code');
    }

    const now = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: session.userId },
        data: { mfaEnabled: true },
      });
      await tx.session.update({
        where: { id: session.id },
        data: { mfaVerifiedAt: now, lastReauthAt: now },
      });
      await recordAuditEvent(tx, {
        actorUserId: session.userId,
        actorEmail: session.user.email,
        actorRole: session.user.platformRole,
        action: 'MFA_ENABLED',
        resourceType: 'User',
        resourceId: session.userId,
        ipAddress: req.clientIp,
        requestId: req.requestId,
      });
    });

    res.json({ message: 'MFA enabled and verified', mfaVerified: true });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/mfa/verify', authLimiter, async (req, res, next) => {
  try {
    const session = await getSessionFromCookie(req);
    const csrfHeader = req.header('x-csrf-token');
    if (!csrfHeader || csrfHeader !== session.csrfToken) {
      throw new AppError(403, 'CSRF_INVALID', 'Invalid CSRF token');
    }

    const { code } = z.object({ code: z.string().trim().min(6).max(8) }).parse(req.body);
    if (!session.user.mfaEnabled || !session.user.mfaSecretEncrypted) {
      throw new AppError(400, 'MFA_NOT_ENABLED', 'MFA is not enabled on this account');
    }
    const secret = decryptSecret(session.user.mfaSecretEncrypted);
    if (!verifyTotpCode(secret, code)) {
      await recordAuditEvent(prisma, {
        actorUserId: session.userId,
        actorEmail: session.user.email,
        actorRole: session.user.platformRole,
        action: 'LOGIN_MFA_FAILED',
        resourceType: 'Session',
        resourceId: session.id,
        ipAddress: req.clientIp,
        requestId: req.requestId,
      });
      throw new AppError(401, 'INVALID_MFA_CODE', 'Invalid authenticator code');
    }

    const now = new Date();
    await prisma.session.update({
      where: { id: session.id },
      data: { mfaVerifiedAt: now, lastReauthAt: now },
    });

    await recordAuditEvent(prisma, {
      actorUserId: session.userId,
      actorEmail: session.user.email,
      actorRole: session.user.platformRole,
      action: 'MFA_VERIFIED',
      resourceType: 'Session',
      resourceId: session.id,
      ipAddress: req.clientIp,
      requestId: req.requestId,
    });

    res.json({ message: 'MFA verified', mfaVerified: true });
  } catch (err) {
    next(err);
  }
});

// Authenticated MFA Re-enrollment (never disables MFA during rotation)
authRouter.post(
  '/mfa/re-enroll/start',
  authenticateSession,
  verifyCsrf,
  requireMfaVerified,
  requireRecentReauth,
  async (req, res, next) => {
    try {
      const setup = await generateTotpSetup(req.auth!.email);
      const reEnrollToken = encryptSecret(
        JSON.stringify({
          userId: req.auth!.userId,
          secretBase32: setup.secretBase32,
          exp: Date.now() + 10 * 60 * 1000,
        }),
      );
      res.json({
        secretBase32: setup.secretBase32,
        qrDataUrl: setup.qrDataUrl,
        otpauthUri: setup.uri,
        reEnrollToken,
      });
    } catch (err) {
      next(err);
    }
  },
);

authRouter.post(
  '/mfa/re-enroll/confirm',
  authenticateSession,
  verifyCsrf,
  requireMfaVerified,
  requireRecentReauth,
  async (req, res, next) => {
    try {
      const { reEnrollToken, code } = z
        .object({
          reEnrollToken: z.string().min(10),
          code: z.string().trim().min(6).max(8),
        })
        .parse(req.body);

      let parsed: { userId: string; secretBase32: string; exp: number };
      try {
        parsed = JSON.parse(decryptSecret(reEnrollToken));
      } catch {
        throw new AppError(400, 'INVALID_REENROLL_TOKEN', 'Invalid or expired re-enrollment token');
      }

      if (parsed.userId !== req.auth!.userId || parsed.exp < Date.now()) {
        throw new AppError(400, 'INVALID_REENROLL_TOKEN', 'Re-enrollment token expired');
      }
      if (!verifyTotpCode(parsed.secretBase32, code)) {
        throw new AppError(400, 'INVALID_MFA_CODE', 'Invalid authenticator code');
      }

      const now = new Date();
      await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: req.auth!.userId },
          data: {
            mfaEnabled: true,
            mfaSecretEncrypted: encryptSecret(parsed.secretBase32),
          },
        });
        await tx.session.update({
          where: { id: req.auth!.sessionId },
          data: { mfaVerifiedAt: now, lastReauthAt: now },
        });
        await recordAuditEvent(tx, {
          actorUserId: req.auth!.userId,
          actorEmail: req.auth!.email,
          actorRole: req.auth!.platformRole,
          action: 'MFA_REENROLLED',
          resourceType: 'User',
          resourceId: req.auth!.userId,
          ipAddress: req.clientIp,
          requestId: req.requestId,
        });
      });

      res.json({ message: 'Authenticator re-enrolled successfully', mfaVerified: true });
    } catch (err) {
      next(err);
    }
  },
);

authRouter.post('/reauth', authenticateSession, verifyCsrf, requireMfaVerified, async (req, res, next) => {
  try {
    const { password, mfaCode } = z
      .object({
        password: z.string().optional(),
        mfaCode: z.string().optional(),
      })
      .parse(req.body);

    const user = await prisma.user.findUnique({ where: { id: req.auth!.userId } });
    if (!user) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');

    let verified = false;
    if (password && (await verifyPassword(user.passwordHash, password))) {
      verified = true;
    } else if (mfaCode && user.mfaSecretEncrypted) {
      verified = verifyTotpCode(decryptSecret(user.mfaSecretEncrypted), mfaCode);
    }

    if (!verified) {
      throw new AppError(401, 'REAUTH_FAILED', 'Invalid password or MFA code');
    }

    await prisma.session.update({
      where: { id: req.auth!.sessionId },
      data: { lastReauthAt: new Date() },
    });

    res.json({ message: 'Re-authentication confirmed', validForMinutes: 15 });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/forgot-password/verify-birthday', authLimiter, async (req, res, next) => {
  try {
    const input = verifyBirthdaySchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email: input.email } });

    if (!user || user.status === 'DISABLED' || !user.birthday || user.birthday !== input.birthday) {
      throw new AppError(400, 'BIRTHDAY_MISMATCH', 'Email address or birthday did not match our records.');
    }

    res.json({
      verified: true,
      message: 'Birthday confirmed. Please enter your new password.',
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/forgot-password', authLimiter, async (req, res, next) => {
  try {
    const input = forgotPasswordByBirthdaySchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email: input.email } });

    if (!user || user.status === 'DISABLED' || !user.birthday || user.birthday !== input.birthday) {
      throw new AppError(400, 'BIRTHDAY_MISMATCH', 'Email address or birthday did not match our records.');
    }

    const passwordHash = await hashPassword(input.password);
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          resetTokenHash: null,
          resetExpiresAt: null,
        },
      });
      await tx.session.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await recordAuditEvent(tx, {
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: user.platformRole,
        action: 'PASSWORD_RESET_BY_BIRTHDAY_COMPLETED',
        resourceType: 'User',
        resourceId: user.id,
        ipAddress: req.clientIp,
        requestId: req.requestId,
      });
    });

    await syncSupabasePassword(user.supabaseUserId, input.password);

    res.json({
      message: 'Password updated successfully. You can now sign in with your new password.',
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/reset-password', authLimiter, async (req, res, next) => {
  try {
    const { token, password } = z
      .object({
        token: z.string().min(10),
        password: passwordSchema,
      })
      .parse(req.body);

    const user = await prisma.user.findFirst({
      where: { resetTokenHash: sha256(token) },
    });

    if (!user || !user.resetExpiresAt || user.resetExpiresAt < new Date()) {
      throw new AppError(400, 'INVALID_RESET_TOKEN', 'Reset link is invalid or expired.');
    }

    const passwordHash = await hashPassword(password);
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash,
          status: user.status === 'PENDING_VERIFICATION' ? 'ACTIVE' : user.status,
          emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
          resetTokenHash: null,
          resetExpiresAt: null,
        },
      });
      // Revoke all existing sessions on password reset
      await tx.session.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await recordAuditEvent(tx, {
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: user.platformRole,
        action: 'PASSWORD_RESET_COMPLETED',
        resourceType: 'User',
        resourceId: user.id,
        ipAddress: req.clientIp,
        requestId: req.requestId,
      });
    });

    res.json({ message: 'Password updated successfully. Please log in with your new password.' });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/invite-info', async (req, res, next) => {
  try {
    const token = String(req.query.token || '');
    if (!token) throw new AppError(400, 'MISSING_TOKEN', 'Invitation token required');

    const invite = await prisma.invitation.findUnique({
      where: { tokenHash: sha256(token) },
      include: { business: true, role: true },
    });

    if (!invite || invite.revokedAt || invite.acceptedAt || invite.expiresAt < new Date()) {
      throw new AppError(400, 'INVALID_INVITE', 'Invitation is invalid, accepted, or expired');
    }

    const existingUser = await prisma.user.findUnique({
      where: { email: invite.email },
      select: { id: true, name: true },
    });

    res.json({
      email: invite.email,
      targetType: invite.targetType,
      businessName: invite.business?.name ?? null,
      roleName: invite.role?.name ?? invite.platformRole ?? null,
      existingAccount: Boolean(existingUser),
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/accept-invite', authLimiter, async (req, res, next) => {
  try {
    const input = z
      .object({
        token: z.string().min(10),
        name: z.string().trim().min(2).max(120).optional(),
        password: passwordSchema.optional(),
      })
      .parse(req.body);

    const invite = await prisma.invitation.findUnique({
      where: { tokenHash: sha256(input.token) },
    });

    if (!invite || invite.revokedAt || invite.acceptedAt || invite.expiresAt < new Date()) {
      throw new AppError(400, 'INVALID_INVITE', 'Invitation is invalid or expired');
    }

    await prisma.$transaction(async (tx) => {
      let user = await tx.user.findUnique({ where: { email: invite.email } });
      if (!user) {
        if (!input.name || !input.password) {
          throw new AppError(400, 'ACCOUNT_DETAILS_REQUIRED', 'Name and password required');
        }
        user = await tx.user.create({
          data: {
            email: invite.email,
            name: input.name,
            passwordHash: await hashPassword(input.password),
            platformRole:
              invite.targetType === 'PLATFORM_ADMIN' && invite.platformRole
                ? invite.platformRole
                : 'USER',
            status: 'ACTIVE',
            emailVerifiedAt: new Date(),
          },
        });
      } else {
        if (user.status === 'DISABLED') {
          throw new AppError(403, 'ACCOUNT_DISABLED', 'Your user account has been disabled');
        }
        const updateData: {
          platformRole?: 'ADMIN' | 'SUPER_ADMIN';
          status?: 'ACTIVE';
          emailVerifiedAt?: Date;
        } = {};
        if (invite.targetType === 'PLATFORM_ADMIN' && invite.platformRole) {
          updateData.platformRole = invite.platformRole as 'ADMIN' | 'SUPER_ADMIN';
        }
        if (user.status === 'PENDING_VERIFICATION') {
          updateData.status = 'ACTIVE';
          updateData.emailVerifiedAt = user.emailVerifiedAt ?? new Date();
        }
        if (Object.keys(updateData).length > 0) {
          user = await tx.user.update({
            where: { id: user.id },
            data: updateData,
          });
        }
      }

      if (invite.targetType === 'BUSINESS_STAFF' && invite.businessId && invite.roleId) {
        await tx.businessMembership.upsert({
          where: {
            userId_businessId: {
              userId: user.id,
              businessId: invite.businessId,
            },
          },
          update: { roleId: invite.roleId, status: 'ACTIVE' },
          create: {
            userId: user.id,
            businessId: invite.businessId,
            roleId: invite.roleId,
            status: 'ACTIVE',
          },
        });
      }

      await tx.invitation.update({
        where: { id: invite.id },
        data: { acceptedAt: new Date() },
      });

      await recordAuditEvent(tx, {
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: user.platformRole,
        businessId: invite.businessId,
        action: 'INVITATION_ACCEPTED',
        resourceType: 'Invitation',
        resourceId: invite.id,
        ipAddress: req.clientIp,
        requestId: req.requestId,
      });
    });

    res.json({ message: 'Invitation accepted. You may now sign in.' });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', async (req, res, next) => {
  try {
    const rawCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    if (!rawCookie) {
      const flags = await getCachedFeatureFlags();
      res.json({
        authenticated: false,
        publicConfig: {
          enableDemoQuickfill: env.ENABLE_DEMO_QUICKFILL,
          enableMfa: env.ENABLE_MFA,
          supabaseAuthEnabled: isSupabaseAuthEnabled(),
          enablePublicRegistration: flags.enablePublicRegistration !== false,
          maintenanceMode: flags.maintenanceMode === true,
        },
      });
      return;
    }

    const session = await prisma.session.findUnique({
      where: { tokenHash: sha256(rawCookie) },
      include: {
        user: {
          include: {
            memberships: {
              where: { status: 'ACTIVE' },
              include: { role: true, business: { include: { settings: true } } },
            },
          },
        },
      },
    });

    if (
      !session ||
      session.revokedAt ||
      session.expiresAt < new Date() ||
      session.user.status !== 'ACTIVE'
    ) {
      const flags = await getCachedFeatureFlags();
      res.json({
        authenticated: false,
        publicConfig: {
          enableDemoQuickfill: env.ENABLE_DEMO_QUICKFILL,
          enableMfa: env.ENABLE_MFA,
          supabaseAuthEnabled: isSupabaseAuthEnabled(),
          enablePublicRegistration: flags.enablePublicRegistration !== false,
          maintenanceMode: flags.maintenanceMode === true,
        },
      });
      return;
    }

    const activeMemberships = session.user.memberships.map((m) => ({
      businessId: m.businessId,
      businessName: m.business.name,
      status: m.business.status,
      roleCode: m.role.code,
      settings: m.business.settings,
    }));

    const activeMembership =
      activeMemberships.find((m) => m.businessId === session.activeBusinessId) ??
      activeMemberships[0] ??
      null;

    const [flags, unreadNotifications] = await Promise.all([
      getCachedFeatureFlags(),
      prisma.notification.count({
        where: { userId: session.userId, readAt: null },
      }),
    ]);

    const isPrivileged =
      session.user.platformRole === 'ADMIN' || session.user.platformRole === 'SUPER_ADMIN';

    res.json({
      authenticated: true,
      csrfToken: session.csrfToken,
      mfaRequired: env.ENABLE_MFA
        ? isPrivileged
          ? !session.mfaVerifiedAt
          : session.user.mfaEnabled && !session.mfaVerifiedAt
        : false,
      mfaSetupRequired: env.ENABLE_MFA && isPrivileged && !session.user.mfaEnabled,
      user: {
        id: session.user.id,
        name: session.user.name,
        email: session.user.email,
        phone: session.user.phone,
        platformRole: session.user.platformRole,
        status: session.user.status,
        mfaEnabled: session.user.mfaEnabled,
      },
      activeBusiness: activeMembership
        ? {
            id: activeMembership.businessId,
            name: activeMembership.businessName,
            status: activeMembership.status,
            roleCode: activeMembership.roleCode,
            settings: activeMembership.settings,
          }
        : null,
      businesses: activeMemberships.map((m) => ({
        businessId: m.businessId,
        businessName: m.businessName,
        status: m.status,
        roleCode: m.roleCode,
      })),
      featureFlags: flags,
      unreadNotifications,
      publicConfig: {
        enableDemoQuickfill: env.ENABLE_DEMO_QUICKFILL,
        enableMfa: env.ENABLE_MFA,
        supabaseAuthEnabled: isSupabaseAuthEnabled(),
        enablePublicRegistration: flags.enablePublicRegistration !== false,
        maintenanceMode: flags.maintenanceMode === true,
      },
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/switch-business', authenticateSession, verifyCsrf, requireMfaVerified, async (req, res, next) => {
  try {
    const { businessId } = z.object({ businessId: z.string().uuid() }).parse(req.body);
    const membership = req.auth!.businesses.find((b) => b.businessId === businessId);
    if (!membership) {
      throw new AppError(403, 'FORBIDDEN', 'You are not a member of that business');
    }

    await prisma.session.update({
      where: { id: req.auth!.sessionId },
      data: { activeBusinessId: businessId },
    });

    res.json({ message: 'Switched workspace', activeBusinessId: businessId });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/sessions', authenticateSession, requireMfaVerified, async (req, res, next) => {
  try {
    const sessions = await prisma.session.findMany({
      where: { userId: req.auth!.userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        ipAddress: true,
        userAgent: true,
        mfaVerifiedAt: true,
        createdAt: true,
        expiresAt: true,
      },
    });
    res.json({
      sessions: sessions.map((s) => ({
        ...s,
        isCurrent: s.id === req.auth!.sessionId,
      })),
    });
  } catch (err) {
    next(err);
  }
});

authRouter.delete('/sessions/:id', authenticateSession, verifyCsrf, requireMfaVerified, async (req, res, next) => {
  try {
    const sessionId = String(req.params.id);
    const target = await prisma.session.findFirst({
      where: { id: sessionId, userId: req.auth!.userId },
    });
    if (!target) throw new AppError(404, 'SESSION_NOT_FOUND', 'Session not found');

    await prisma.session.update({
      where: { id: target.id },
      data: { revokedAt: new Date() },
    });
    res.json({ message: 'Session revoked' });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', async (req, res, next) => {
  try {
    const rawCookie = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    if (rawCookie) {
      await prisma.session.updateMany({
        where: { tokenHash: sha256(rawCookie), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    res.json({ message: 'Logged out successfully' });
  } catch (err) {
    next(err);
  }
});
