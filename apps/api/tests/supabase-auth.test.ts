import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { assertIsolatedTestDatabase } from './setup.js';
import { env } from '../src/config/env.js';
import { ensureBaseRolesAndSettings } from '../src/lib/bootstrap.js';
import { prisma } from '../src/lib/prisma.js';

const {
  signUpMock,
  getUserMock,
  verifyOtpMock,
  resendMock,
  signInWithPasswordMock,
} = vi.hoisted(() => ({
  signUpMock: vi.fn(),
  getUserMock: vi.fn(),
  verifyOtpMock: vi.fn(),
  resendMock: vi.fn(),
  signInWithPasswordMock: vi.fn(),
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({
    auth: {
      signUp: signUpMock,
      getUser: getUserMock,
      verifyOtp: verifyOtpMock,
      resend: resendMock,
      signInWithPassword: signInWithPasswordMock,
    },
  })),
}));

import { createApp } from '../src/app.js';

const app = createApp();

describe('Supabase Authentication Registration & Verification Flow', () => {
  const suffix = Date.now().toString(36);
  const email1 = `sb-user1-${suffix}@example.com`;
  const email2 = `sb-user2-${suffix}@example.com`;
  const password = 'SupabaseUser#2026';

  const mutableEnv = env as {
    SUPABASE_URL?: string;
    SUPABASE_ANON_KEY?: string;
  };
  let prevUrl: string | undefined;
  let prevAnonKey: string | undefined;

  beforeAll(async () => {
    assertIsolatedTestDatabase();
    await ensureBaseRolesAndSettings();
    prevUrl = mutableEnv.SUPABASE_URL;
    prevAnonKey = mutableEnv.SUPABASE_ANON_KEY;
    mutableEnv.SUPABASE_URL = 'https://example-project.supabase.co';
    mutableEnv.SUPABASE_ANON_KEY = 'sb-test-anon-key';
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterAll(async () => {
    mutableEnv.SUPABASE_URL = prevUrl;
    mutableEnv.SUPABASE_ANON_KEY = prevAnonKey;
    await prisma.user.deleteMany({
      where: { email: { in: [email1, email2] } },
    });
  });

  it('registers with Supabase, sends verification redirect, and activates account on Supabase accessToken', async () => {
    const publicCfg = await request(app).get('/api/v1/auth/public-config');
    expect(publicCfg.status).toBe(200);
    expect(publicCfg.body.supabaseAuthEnabled).toBe(true);

    signUpMock.mockResolvedValue({
      data: {
        user: {
          id: `sb-uid-1-${suffix}`,
          email: email1,
          email_confirmed_at: null,
          identities: [{ id: 'id-1' }],
        },
      },
      error: null,
    });

    const regRes = await request(app).post('/api/v1/auth/register').send({
      name: 'Supabase Merchant',
      email: email1,
      password,
      birthday: '1995-09-10',
    });

    expect(regRes.status).toBe(201);
    expect(regRes.body.verificationProvider).toBe('supabase');
    expect(regRes.body.devVerifyToken).toBeUndefined();
    expect(signUpMock).toHaveBeenCalledWith(
      expect.objectContaining({
        email: email1,
        options: expect.objectContaining({
          emailRedirectTo: `${env.APP_ORIGIN}/verify-email`,
          data: expect.objectContaining({
            name: 'Supabase Merchant',
            birthday: '1995-09-10',
          }),
        }),
      }),
    );

    const pendingUser = await prisma.user.findUniqueOrThrow({ where: { email: email1 } });
    expect(pendingUser.status).toBe('PENDING_VERIFICATION');
    expect(pendingUser.supabaseUserId).toBe(`sb-uid-1-${suffix}`);
    expect(pendingUser.birthday).toBe('1995-09-10');

    // Login fails while unconfirmed on both local DB and Supabase
    signInWithPasswordMock.mockResolvedValue({
      data: { user: { id: `sb-uid-1-${suffix}`, email_confirmed_at: null } },
      error: null,
    });
    const unverifiedLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: email1, password });
    expect(unverifiedLogin.status).toBe(403);
    expect(unverifiedLogin.body.error.code).toBe('EMAIL_NOT_VERIFIED');

    // Resend verification dispatches via Supabase
    resendMock.mockResolvedValue({ data: {}, error: null });
    const resendRes = await request(app)
      .post('/api/v1/auth/resend-verification')
      .send({ email: email1 });
    expect(resendRes.status).toBe(200);
    expect(resendMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'signup',
        email: email1,
        options: expect.objectContaining({
          emailRedirectTo: `${env.APP_ORIGIN}/verify-email`,
        }),
      }),
    );

    // Supabase redirect accessToken verifies email cleanly
    getUserMock.mockResolvedValue({
      data: {
        user: {
          id: `sb-uid-1-${suffix}`,
          email: email1,
          email_confirmed_at: '2026-12-01T10:00:00.000Z',
        },
      },
      error: null,
    });

    const verifyRes = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ accessToken: 'supabase-access-token-123456' });
    expect(verifyRes.status).toBe(200);
    expect(getUserMock).toHaveBeenCalledWith('supabase-access-token-123456');

    const activeUser = await prisma.user.findUniqueOrThrow({ where: { email: email1 } });
    expect(activeUser.status).toBe('ACTIVE');
    expect(activeUser.emailVerifiedAt).toBeTruthy();

    const verifiedLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: email1, password });
    expect(verifiedLogin.status).toBe(200);
  });

  it('supports Supabase tokenHash OTP verification and login-time confirmation sync', async () => {
    signUpMock.mockResolvedValue({
      data: {
        user: {
          id: `sb-uid-2-${suffix}`,
          email: email2,
          email_confirmed_at: null,
          identities: [{ id: 'id-2' }],
        },
      },
      error: null,
    });

    const regRes = await request(app).post('/api/v1/auth/register').send({
      name: 'Supabase TokenHash User',
      email: email2,
      password,
      birthday: '1993-02-20',
    });
    expect(regRes.status).toBe(201);

    verifyOtpMock.mockResolvedValue({
      data: {
        user: {
          id: `sb-uid-2-${suffix}`,
          email: email2,
          email_confirmed_at: '2026-12-01T10:05:00.000Z',
        },
      },
      error: null,
    });

    const verifyRes = await request(app)
      .post('/api/v1/auth/verify-email')
      .send({ tokenHash: 'supabase-token-hash-123456', type: 'signup' });
    expect(verifyRes.status).toBe(200);
    expect(verifyOtpMock).toHaveBeenCalledWith({
      token_hash: 'supabase-token-hash-123456',
      type: 'signup',
    });

    const verifiedUser = await prisma.user.findUniqueOrThrow({ where: { email: email2 } });
    expect(verifiedUser.status).toBe('ACTIVE');
  });
});
