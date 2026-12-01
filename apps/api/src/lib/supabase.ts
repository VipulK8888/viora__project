import { createClient, type EmailOtpType } from '@supabase/supabase-js';
import { env } from '../config/env.js';
import { AppError } from '../middleware/errorHandler.js';

export function isSupabaseAuthEnabled(): boolean {
  return Boolean(env.SUPABASE_URL && env.SUPABASE_ANON_KEY);
}

function getSupabasePublicClient() {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
    throw new AppError(500, 'SUPABASE_NOT_CONFIGURED', 'Supabase authentication is not configured');
  }
  return createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

function getSupabaseAdminClient() {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return null;
  }
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

export async function signUpWithSupabase(params: {
  email: string;
  password: string;
  name: string;
  birthday: string;
  phone?: string;
}): Promise<{ supabaseUserId: string; emailConfirmed: boolean }> {
  const supabase = getSupabasePublicClient();
  const { data, error } = await supabase.auth.signUp({
    email: params.email,
    password: params.password,
    options: {
      emailRedirectTo: `${env.APP_ORIGIN}/verify-email`,
      data: {
        name: params.name,
        birthday: params.birthday,
        phone: params.phone ?? null,
      },
    },
  });

  if (error) {
    const msg = error.message || 'Unable to register with Supabase Authentication';
    if (msg.toLowerCase().includes('already') || error.status === 422) {
      throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
    }
    throw new AppError(error.status && error.status >= 400 && error.status < 500 ? error.status : 400, 'SUPABASE_SIGNUP_FAILED', msg);
  }

  if (!data.user || (Array.isArray(data.user.identities) && data.user.identities.length === 0)) {
    throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
  }

  return {
    supabaseUserId: data.user.id,
    emailConfirmed: Boolean(data.user.email_confirmed_at),
  };
}

export async function verifySupabaseEmailToken(params: {
  accessToken?: string;
  tokenHash?: string;
  type?: string;
}): Promise<{ supabaseUserId: string; email: string }> {
  const supabase = getSupabasePublicClient();

  if (params.accessToken) {
    const { data, error } = await supabase.auth.getUser(params.accessToken);
    if (error || !data.user?.email) {
      throw new AppError(400, 'INVALID_TOKEN', error?.message || 'Supabase verification session is invalid or expired.');
    }
    if (!data.user.email_confirmed_at) {
      throw new AppError(400, 'EMAIL_NOT_CONFIRMED', 'Email address has not been confirmed yet.');
    }
    return {
      supabaseUserId: data.user.id,
      email: data.user.email.toLowerCase(),
    };
  }

  if (params.tokenHash) {
    const allowedTypes: EmailOtpType[] = ['signup', 'email', 'magiclink'];
    const requestedType =
      params.type && allowedTypes.includes(params.type as EmailOtpType)
        ? (params.type as EmailOtpType)
        : 'signup';

    let result = await supabase.auth.verifyOtp({
      token_hash: params.tokenHash,
      type: requestedType,
    });

    if ((result.error || !result.data.user) && requestedType !== 'email') {
      result = await supabase.auth.verifyOtp({
        token_hash: params.tokenHash,
        type: 'email',
      });
    }

    if (result.error || !result.data.user?.email) {
      throw new AppError(400, 'INVALID_TOKEN', result.error?.message || 'Verification link is invalid or expired.');
    }

    return {
      supabaseUserId: result.data.user.id,
      email: result.data.user.email.toLowerCase(),
    };
  }

  throw new AppError(400, 'INVALID_TOKEN', 'Verification token is missing.');
}

export async function resendSupabaseVerificationEmail(email: string): Promise<void> {
  const supabase = getSupabasePublicClient();
  const { error } = await supabase.auth.resend({
    type: 'signup',
    email,
    options: {
      emailRedirectTo: `${env.APP_ORIGIN}/verify-email`,
    },
  });
  if (error) {
    throw new AppError(400, 'SUPABASE_RESEND_FAILED', error.message || 'Could not resend verification email.');
  }
}

export async function checkSupabaseEmailConfirmedByLogin(
  email: string,
  password: string,
): Promise<{ supabaseUserId: string; emailConfirmed: boolean } | null> {
  if (!isSupabaseAuthEnabled()) return null;
  const supabase = getSupabasePublicClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    return null;
  }
  return {
    supabaseUserId: data.user.id,
    emailConfirmed: Boolean(data.user.email_confirmed_at),
  };
}

export async function syncSupabasePassword(
  supabaseUserId: string | null | undefined,
  newPassword: string,
): Promise<void> {
  if (!supabaseUserId) return;
  const admin = getSupabaseAdminClient();
  if (!admin) return;
  try {
    await admin.auth.admin.updateUserById(supabaseUserId, { password: newPassword });
  } catch {
    // Do not block local password reset if Supabase service role key is absent or network fails
  }
}
