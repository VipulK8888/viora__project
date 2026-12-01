import React, { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'motion/react';
import {
  INDIAN_STATES,
  extractStateFromGstin,
} from '@viora/shared';
import {
  ArrowRight,
  Building2,
  Calendar,
  CheckCircle2,
  KeyRound,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { api, getCsrfToken, setCsrfToken } from '../lib/api';
import { computeTotpCodeClient } from '../lib/totpPreview';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { BrandLogo, BrandMarkSvg } from '../components/BrandLogo';
import { LoadingPanel } from '../components/ui';

function BigBrandLogo() {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      className="flex flex-col items-center text-center"
    >
      <div className="flex items-center gap-5">
        <BrandMarkSvg className="h-24 w-24 shrink-0 drop-shadow-2xl" />
        <div className="h-20 w-0.5 bg-white/25" />
        <div className="text-left">
          <div className="font-display text-4xl font-extrabold tracking-tight uppercase text-white sm:text-5xl">
            VIORA <span className="italic text-[#538FE2]">BILLS</span>
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs font-semibold tracking-[0.2em] uppercase text-slate-300">
            <span>BILLING</span>
            <span className="text-[#FF6A2B]">|</span>
            <span>INVOICING</span>
            <span className="text-[#FF6A2B]">|</span>
            <span>PAYMENTS</span>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

function AuthShell({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  const { theme, toggleTheme } = useTheme();
  return (
    <div className="flex min-h-screen">
      {/* Left 50% split with big company logo */}
      <div className="relative hidden w-1/2 flex-col items-center justify-center overflow-hidden bg-[#0D1A33] p-12 text-white lg:flex">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(143,180,227,0.08)_0,transparent_70%)]" />
        <BigBrandLogo />
      </div>

      {/* Right 50% split with login form */}
      <div className="relative flex w-full flex-1 flex-col items-center justify-center bg-[#F4F7FB] p-6 sm:p-12 lg:w-1/2">
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          className="absolute right-4 top-4 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50 sm:right-6 sm:top-6"
        >
          {theme === 'dark' ? (
            <>
              <Sun className="h-3.5 w-3.5 text-amber-400" />
              <span>White</span>
            </>
          ) : (
            <>
              <Moon className="h-3.5 w-3.5 text-[#0D1A33]" />
              <span>Dark</span>
            </>
          )}
        </button>
        <div className="mb-6 lg:hidden">
          <BrandLogo subtitle="Billing Suite" />
        </div>
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: 'easeOut' }}
          className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8 shadow-sm"
        >
          <h2 className="font-display text-xl font-semibold text-[#0D1A33]">{title}</h2>
          <p className="mt-1 text-xs text-slate-500">{subtitle}</p>
          <div className="mt-6">{children}</div>
        </motion.div>
      </div>
    </div>
  );
}

export function LoginPage() {
  const { auth, refetchAuth } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [showMfaField, setShowMfaField] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const { data: fetchedConfig } = useQuery({
    queryKey: ['public-config'],
    queryFn: () =>
      api.get<{
        enableDemoQuickfill: boolean;
        enableMfa?: boolean;
        enablePublicRegistration: boolean;
      }>('/auth/public-config'),
    enabled: !auth?.publicConfig,
    staleTime: 300_000,
  });
  const pubConfig = auth?.publicConfig ?? fetchedConfig;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.post<{
        csrfToken: string;
        mfaRequired: boolean;
        mfaSetupRequired: boolean;
        user: { platformRole: string };
      }>('/auth/login', { email, password, mfaCode: mfaCode || undefined });

      setCsrfToken(res.csrfToken);
      await refetchAuth();

      if (res.mfaRequired) {
        navigate('/mfa');
        return;
      }
      if (res.user.platformRole === 'SUPER_ADMIN') navigate('/super-admin');
      else if (res.user.platformRole === 'ADMIN') navigate('/admin');
      else navigate('/app');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign in failed';
      setError(msg);
      if (msg.toLowerCase().includes('mfa') || msg.toLowerCase().includes('authenticator')) {
        setShowMfaField(true);
      }
    } finally {
      setLoading(false);
    }
  };

  const quickFill = (e: string, p: string) => {
    setEmail(e);
    setPassword(p);
    setError('');
  };

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in to access your Viora Bills portal"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="login-email" className="block text-xs font-semibold text-slate-700">
            Email Address
          </label>
          <div className="relative mt-1">
            <Mail className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              id="login-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@company.in"
              className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm focus:border-[#0D1A33] focus:outline-none"
              required
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="login-password" className="block text-xs font-medium text-slate-700">
              Password
            </label>
            <Link to="/forgot-password" className="text-xs font-medium text-[#FF6A2B] hover:underline">
              Forgot password?
            </Link>
          </div>
          <div className="relative mt-1">
            <Lock className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              id="login-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm focus:border-[#0D1A33] focus:outline-none"
              required
            />
          </div>
        </div>

        {showMfaField && (
          <div>
            <label htmlFor="login-mfa-code" className="block text-xs font-medium text-slate-700">
              6-digit authenticator code (optional unless enabled)
            </label>
            <input
              id="login-mfa-code"
              type="text"
              value={mfaCode}
              onChange={(e) => setMfaCode(e.target.value)}
              placeholder="123456"
              maxLength={6}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums tracking-widest focus:border-[#0D1A33] focus:outline-none"
            />
          </div>
        )}

        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0D1A33] py-2 text-sm font-medium text-white transition-colors hover:bg-[#16274a] disabled:opacity-60"
        >
          {loading ? 'Signing in...' : 'Sign in'}
          <ArrowRight className="h-4 w-4 text-[#FF6A2B]" />
        </button>
      </form>

      {pubConfig?.enablePublicRegistration !== false && (
        <p className="mt-5 text-center text-xs text-slate-600">
          New to Viora Bills?{' '}
          <Link to="/register" className="font-semibold text-[#FF6A2B] hover:underline">
            Create a business account
          </Link>
        </p>
      )}

      {pubConfig?.enableDemoQuickfill && (
        <div className="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-3.5">
          <div className="text-xs font-medium text-slate-700">
            Prototype demo accounts (click to fill)
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => quickFill('owner@nashiktraders.in', 'VioraUser@123')}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-left text-xs font-medium text-[#0D1A33] hover:border-slate-400 transition-colors"
            >
              Business Owner
              <div className="font-normal text-slate-500 text-[11px]">Nashik Precision</div>
            </button>
            <button
              type="button"
              onClick={() => quickFill('billing@nashiktraders.in', 'VioraUser@123')}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-left text-xs font-medium text-[#0D1A33] hover:border-slate-400 transition-colors"
            >
              Billing Staff
              <div className="font-normal text-slate-500 text-[11px]">Scoped RBAC</div>
            </button>
            <button
              type="button"
              onClick={() => quickFill('admin@viorabills.in', 'VioraAdmin@123')}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-left text-xs font-medium text-[#0D1A33] hover:border-slate-400 transition-colors"
            >
              Platform Admin
              <div className="font-normal text-slate-500 text-[11px]">
                {pubConfig?.enableMfa ? 'MFA Enforced' : 'Operations Portal'}
              </div>
            </button>
            <button
              type="button"
              onClick={() => quickFill('superadmin@viorabills.in', 'VioraSuper@123')}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-left text-xs font-medium text-[#0D1A33] hover:border-slate-400 transition-colors"
            >
              Super Admin
              <div className="font-normal text-slate-500 text-[11px]">
                {pubConfig?.enableMfa ? 'Governance + MFA' : 'Governance Portal'}
              </div>
            </button>
          </div>
        </div>
      )}
    </AuthShell>
  );
}

export function RegisterPage() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [birthday, setBirthday] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [devToken, setDevToken] = useState<string | null>(null);
  const [supabasePendingEmail, setSupabasePendingEmail] = useState<string | null>(null);
  const [resendNotice, setResendNotice] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const todayIso = new Date().toISOString().slice(0, 10);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.post<{
        message: string;
        email?: string;
        verificationProvider?: 'supabase' | 'outbox';
        devVerifyToken?: string;
      }>('/auth/register', { name, email, birthday, phone, password });
      if (res.devVerifyToken) {
        setDevToken(res.devVerifyToken);
      } else if (res.verificationProvider === 'supabase') {
        setSupabasePendingEmail(res.email || email);
      } else {
        navigate('/verify-email');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    setError('');
    setResendNotice('');
    try {
      const res = await api.post<{ message: string }>('/auth/resend-verification', {
        email: supabasePendingEmail || email,
      });
      setResendNotice(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resend verification email');
    }
  };

  if (supabasePendingEmail) {
    return (
      <AuthShell
        title="Verify your email"
        subtitle="Supabase Authentication sent a verification link to activate your account."
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-[#8FB4E3]/60 bg-slate-50 p-4 text-xs text-[#0D1A33]">
            <div className="font-bold">Verification Email Sent via Supabase</div>
            <p className="mt-1 text-slate-600">
              We sent a confirmation link to <strong>{supabasePendingEmail}</strong>. Open that email and click the verification link before signing in.
            </p>
          </div>
          {resendNotice && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              {resendNotice}
            </div>
          )}
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}
          <div className="flex flex-col gap-2">
            <button
              type="button"
              onClick={handleResend}
              className="w-full rounded-xl border border-slate-300 bg-white py-2.5 text-xs font-semibold text-[#0D1A33] hover:bg-slate-50"
            >
              Resend Verification Email
            </button>
            <Link
              to="/login"
              className="flex w-full items-center justify-center rounded-xl bg-[#FF6A2B] py-2.5 text-sm font-semibold text-white hover:bg-[#e5581c]"
            >
              Proceed to Sign In
            </Link>
          </div>
        </div>
      </AuthShell>
    );
  }

  if (devToken) {
    return (
      <AuthShell
        title="Verify your email"
        subtitle="Your account was created. Complete email verification to unlock onboarding."
      >
        <div className="space-y-4">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900">
            <div className="font-bold">Outbox Verification Token Ready</div>
            <p className="mt-1">
              Configure Supabase keys for live email delivery, or click below to verify immediately in local evaluation mode:
            </p>
          </div>
          <Link
            to={`/verify-email?token=${devToken}`}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#FF6A2B] py-2.5 text-sm font-semibold text-white hover:bg-[#e5581c]"
          >
            <CheckCircle2 className="h-4 w-4" /> Verify Email Now
          </Link>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Create your account"
      subtitle="Start managing GST & non-GST invoices in under 2 minutes"
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label htmlFor="register-name" className="block text-xs font-semibold text-slate-700">
            Full Name
          </label>
          <input
            id="register-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            placeholder="Yash Kamble"
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-[#0D1A33] focus:outline-none"
          />
        </div>
        <div>
          <label htmlFor="register-email" className="block text-xs font-semibold text-slate-700">
            Work Email
          </label>
          <input
            id="register-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            placeholder="owner@business.in"
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-[#0D1A33] focus:outline-none"
          />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="register-birthday" className="block text-xs font-semibold text-slate-700">
              Birthday (DOB) *
            </label>
            <input
              id="register-birthday"
              type="date"
              value={birthday}
              max={todayIso}
              onChange={(e) => setBirthday(e.target.value)}
              required
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-[#0D1A33] focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="register-phone" className="block text-xs font-semibold text-slate-700">
              Phone (Optional)
            </label>
            <input
              id="register-phone"
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98230 00000"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-[#0D1A33] focus:outline-none"
            />
          </div>
        </div>
        <p className="-mt-1.5 text-[11px] text-slate-500">
          Your birthday is used to confirm your identity if you ever forget your password.
        </p>
        <div>
          <label htmlFor="register-password" className="block text-xs font-semibold text-slate-700">
            Password (min 8 chars, uppercase, lowercase & number)
          </label>
          <input
            id="register-password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            placeholder="StrongPass1"
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-[#0D1A33] focus:outline-none"
          />
        </div>

        {error && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-xl bg-[#FF6A2B] py-2.5 text-sm font-semibold text-white transition hover:bg-[#e5581c] disabled:opacity-60"
        >
          {loading ? 'Creating account...' : 'Create Account'}
        </button>
      </form>
      <p className="mt-5 text-center text-xs text-slate-600">
        Already have an account?{' '}
        <Link to="/login" className="font-bold text-[#0D1A33] hover:underline">
          Sign in
        </Link>
      </p>
    </AuthShell>
  );
}

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const [token, setToken] = useState(params.get('token') || '');
  const [resendEmail, setResendEmail] = useState('');
  const [resendMsg, setResendMsg] = useState('');
  const [status, setStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [msg, setMsg] = useState('');
  const attemptedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const hashRaw = typeof window !== 'undefined' ? window.location.hash.replace(/^#/, '') : '';
    const hashParams = new URLSearchParams(hashRaw);
    const hashError = hashParams.get('error_description') || params.get('error_description');
    if (hashError) {
      setStatus('error');
      setMsg(hashError);
      return;
    }

    const accessToken = hashParams.get('access_token');
    const tokenHash = params.get('token_hash');
    const otpType = hashParams.get('type') || params.get('type') || undefined;
    const t = params.get('token');

    const attemptKey = accessToken || tokenHash || t;
    if (attemptKey && attemptedKeyRef.current !== attemptKey) {
      attemptedKeyRef.current = attemptKey;
      const body = accessToken
        ? { accessToken, type: otpType }
        : tokenHash
          ? { tokenHash, type: otpType }
          : { token: t };
      api
        .post<{ message: string }>('/auth/verify-email', body)
        .then((r) => {
          setStatus('success');
          setMsg(r.message);
        })
        .catch((err) => {
          setStatus('error');
          setMsg(err instanceof Error ? err.message : 'Verification failed');
        });
    }
  }, [params]);

  const handleManual = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const r = await api.post<{ message: string }>('/auth/verify-email', { token });
      setStatus('success');
      setMsg(r.message);
    } catch (err) {
      setStatus('error');
      setMsg(err instanceof Error ? err.message : 'Verification failed');
    }
  };

  const handleResend = async (e: React.FormEvent) => {
    e.preventDefault();
    setResendMsg('');
    try {
      const res = await api.post<{ message: string }>('/auth/resend-verification', {
        email: resendEmail,
      });
      setResendMsg(res.message);
    } catch (err) {
      setStatus('error');
      setMsg(err instanceof Error ? err.message : 'Could not resend verification email');
    }
  };

  return (
    <AuthShell title="Email Verification" subtitle="Activate your Viora Bills user account">
      {status === 'success' ? (
        <div className="space-y-4 text-center">
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
          <p className="text-sm font-medium text-slate-700">{msg}</p>
          <Link
            to="/login"
            className="inline-flex w-full items-center justify-center rounded-xl bg-[#0D1A33] py-2.5 text-sm font-semibold text-white"
          >
            Proceed to Sign In
          </Link>
        </div>
      ) : (
        <div className="space-y-5">
          {msg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {msg}
            </div>
          )}

          <form onSubmit={handleManual} className="space-y-4">
            <div>
              <label htmlFor="verify-email-token" className="block text-xs font-semibold text-slate-700">
                Verification Token
              </label>
              <input
                id="verify-email-token"
                type="text"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Paste verification token"
                required
                className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-xl bg-[#FF6A2B] py-2.5 text-sm font-semibold text-white"
            >
              Verify Email
            </button>
          </form>

          <form onSubmit={handleResend} className="space-y-2.5 border-t border-slate-200 pt-4">
            <label htmlFor="resend-verify-email" className="block text-xs font-semibold text-slate-700">
              Need a fresh Supabase verification email?
            </label>
            <div className="flex gap-2">
              <input
                id="resend-verify-email"
                type="email"
                required
                value={resendEmail}
                onChange={(e) => setResendEmail(e.target.value)}
                placeholder="you@company.in"
                className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                className="rounded-xl bg-[#0D1A33] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#16274a]"
              >
                Resend
              </button>
            </div>
            {resendMsg && <p className="text-xs font-medium text-emerald-700">{resendMsg}</p>}
          </form>
        </div>
      )}
    </AuthShell>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [birthday, setBirthday] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [step, setStep] = useState<'confirm' | 'reset' | 'done'>('confirm');
  const [doneMsg, setDoneMsg] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const todayIso = new Date().toISOString().slice(0, 10);

  const handleConfirmBirthday = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await api.post('/auth/forgot-password/verify-birthday', { email, birthday });
      setStep('reset');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Email or birthday verification failed');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password !== confirmPassword) {
      setError('New password and confirmation do not match');
      return;
    }
    setLoading(true);
    try {
      const res = await api.post<{ message: string }>('/auth/forgot-password', {
        email,
        birthday,
        password,
      });
      setDoneMsg(res.message);
      setStep('done');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update password');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      title="Reset Password via Birthday"
      subtitle="Confirm the email and birthday from registration to set a new password directly"
    >
      {step === 'done' ? (
        <div className="space-y-4 text-center">
          <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
          <p className="text-sm font-medium text-slate-700">{doneMsg}</p>
          <Link
            to="/login"
            className="inline-flex w-full items-center justify-center rounded-xl bg-[#FF6A2B] py-2.5 text-sm font-semibold text-white hover:bg-[#e5581c]"
          >
            Sign In with New Password
          </Link>
        </div>
      ) : step === 'reset' ? (
        <form onSubmit={handleResetPassword} className="space-y-4">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
            Birthday verified for <strong>{email}</strong>
          </div>
          <div>
            <label htmlFor="forgot-new-password" className="block text-xs font-semibold text-slate-700">
              New Password (min 8 chars, uppercase, lowercase & number)
            </label>
            <input
              id="forgot-new-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="StrongPass1"
              required
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="forgot-confirm-password" className="block text-xs font-semibold text-slate-700">
              Confirm New Password
            </label>
            <input
              id="forgot-confirm-password"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter new password"
              required
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          {error && <p className="text-xs font-medium text-rose-600">{error}</p>}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setError('');
                setStep('confirm');
              }}
              className="rounded-xl border border-slate-300 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Back
            </button>
            <button
              type="submit"
              disabled={loading}
              className="flex-1 rounded-xl bg-[#FF6A2B] py-2.5 text-sm font-semibold text-white hover:bg-[#e5581c] disabled:opacity-60"
            >
              {loading ? 'Updating...' : 'Change Password'}
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleConfirmBirthday} className="space-y-4">
          <div>
            <label htmlFor="forgot-email" className="block text-xs font-semibold text-slate-700">
              Registered Email Address
            </label>
            <input
              id="forgot-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@company.in"
              required
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="forgot-birthday" className="block text-xs font-semibold text-slate-700">
              Registered Birthday (Date of Birth)
            </label>
            <div className="relative mt-1">
              <Calendar className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                id="forgot-birthday"
                type="date"
                value={birthday}
                max={todayIso}
                onChange={(e) => setBirthday(e.target.value)}
                required
                className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-sm"
              />
            </div>
          </div>
          {error && <p className="text-xs font-medium text-rose-600">{error}</p>}
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-[#0D1A33] py-2.5 text-sm font-semibold text-white hover:bg-[#16274a] disabled:opacity-60"
          >
            {loading ? 'Verifying Birthday...' : 'Verify Birthday & Continue'}
          </button>
          <Link to="/login" className="block text-center text-xs font-bold text-[#0D1A33] hover:underline">
            Back to Sign In
          </Link>
        </form>
      )}
    </AuthShell>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [token, setToken] = useState(params.get('token') || '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.post('/auth/reset-password', { token, password });
      navigate('/login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reset failed');
    }
  };

  return (
    <AuthShell title="Set New Password" subtitle="Choose a strong password for your account">
      <form onSubmit={submit} className="space-y-4">
        <input
          type="text"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="Reset token"
          required
          className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
        />
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="New password (min 8 chars)"
          required
          className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
        />
        {error && <p className="text-xs text-rose-600">{error}</p>}
        <button
          type="submit"
          className="w-full rounded-xl bg-[#FF6A2B] py-2.5 text-sm font-semibold text-white"
        >
          Update Password
        </button>
      </form>
    </AuthShell>
  );
}

export function AcceptInvitePage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get('token') || '';
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const { data: info, isError: inviteError } = useQuery({
    queryKey: ['invite-info', token],
    queryFn: () =>
      api.get<{
        email: string;
        targetType: string;
        businessName: string | null;
        roleName: string | null;
        existingAccount: boolean;
      }>(`/auth/invite-info?token=${encodeURIComponent(token)}`),
    enabled: Boolean(token),
    retry: false,
  });

  const accept = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.post('/auth/accept-invite', {
        token,
        ...(info?.existingAccount ? {} : { name, password }),
      });
      navigate('/login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not accept invitation');
    }
  };

  return (
    <AuthShell
      title="Accept Invitation"
      subtitle={
        info
          ? `Join ${info.businessName || 'Viora Platform'} as ${info.roleName}`
          : 'Confirm your workspace invitation'
      }
    >
      <form onSubmit={accept} className="space-y-4">
        {inviteError && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            This invitation link is invalid, expired, or has already been accepted.
          </div>
        )}
        {info && (
          <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-700">
            Invited email: <strong>{info.email}</strong>
          </div>
        )}
        {!info?.existingAccount && (
          <>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your Full Name"
              required
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Create password (min 8 chars)"
              required
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </>
        )}
        {error && <p className="text-xs text-rose-600">{error}</p>}
        <button
          type="submit"
          className="w-full rounded-xl bg-[#FF6A2B] py-2.5 text-sm font-semibold text-white"
        >
          Accept & Continue
        </button>
      </form>
    </AuthShell>
  );
}

export function MfaGatePage() {
  const { auth, refetchAuth, logout } = useAuth();
  const navigate = useNavigate();
  const [setupData, setSetupData] = useState<{
    secretBase32: string;
    qrDataUrl: string;
  } | null>(null);
  const [code, setCode] = useState('');
  const [previewCode, setPreviewCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const { data: fetchedConfig } = useQuery({
    queryKey: ['public-config'],
    queryFn: () => api.get<{ enableDemoQuickfill: boolean }>('/auth/public-config'),
    enabled: !auth?.publicConfig,
    staleTime: 300_000,
  });
  const pubConfig = auth?.publicConfig ?? fetchedConfig;

  useEffect(() => {
    if (auth?.mfaSetupRequired && !setupData) {
      api
        .post<{ secretBase32: string; qrDataUrl: string }>('/auth/mfa/setup', {})
        .then(setSetupData)
        .catch((err) => {
          setError(err instanceof Error ? err.message : 'Failed to initialize MFA setup');
        });
    }
  }, [auth?.mfaSetupRequired, setupData]);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const role = auth?.user?.platformRole;
      if (auth?.mfaSetupRequired) {
        await api.post('/auth/mfa/enable', { code });
      } else {
        await api.post('/auth/mfa/verify', { code });
      }
      await refetchAuth();
      if (role === 'SUPER_ADMIN') navigate('/super-admin');
      else if (role === 'ADMIN') navigate('/admin');
      else navigate('/app');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'MFA verification failed');
    } finally {
      setLoading(false);
    }
  };

  const generateDevCode = async () => {
    if (!setupData?.secretBase32) return;
    const c = await computeTotpCodeClient(setupData.secretBase32);
    setPreviewCode(c);
    setCode(c);
  };

  return (
    <AuthShell
      title={auth?.mfaSetupRequired ? 'Set Up MFA Protection' : 'Two-Factor Verification'}
      subtitle="Privileged Admin and Super Admin portals enforce TOTP authentication"
    >
      <div className="space-y-4">
        {auth?.mfaSetupRequired && setupData && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center">
            <img
              src={setupData.qrDataUrl}
              alt="MFA QR Code"
              className="qr-light-surface mx-auto h-40 w-40 rounded-lg border border-slate-200 bg-white p-2"
            />
            <p className="mt-2 text-xs text-slate-600">
              Scan with Google Authenticator / Authy, or enter secret:
            </p>
            <code className="mt-1 inline-block rounded bg-white px-2 py-1 text-xs font-bold text-[#0D1A33] ring-1 ring-slate-200">
              {setupData.secretBase32}
            </code>

            {pubConfig?.enableDemoQuickfill && (
              <div className="mt-3 border-t border-slate-200 pt-2.5">
                <button
                  type="button"
                  onClick={generateDevCode}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#8FB4E3]/25 px-3 py-1.5 text-xs font-semibold text-[#0D1A33] hover:bg-[#8FB4E3]/40"
                >
                  <KeyRound className="h-3.5 w-3.5 text-[#FF6A2B]" />
                  Fill Live Demo TOTP Code
                </button>
                {previewCode && (
                  <span className="ml-2 text-xs font-bold text-emerald-700">{previewCode}</span>
                )}
              </div>
            )}
          </div>
        )}

        <form onSubmit={handleVerify} className="space-y-3">
          <div>
            <label htmlFor="mfa-verify-code" className="block text-xs font-semibold text-slate-700">
              6-Digit Authenticator Code
            </label>
            <input
              id="mfa-verify-code"
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              maxLength={6}
              required
              placeholder="000000"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-center text-lg font-bold tracking-[0.35em] focus:border-[#0D1A33] focus:outline-none"
            />
          </div>
          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {error}
            </div>
          )}
          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#FF6A2B] py-2.5 text-sm font-semibold text-white hover:bg-[#e5581c]"
          >
            <ShieldCheck className="h-4 w-4" />
            {loading ? 'Verifying...' : 'Verify & Enter Portal'}
          </button>
        </form>

        <button
          type="button"
          onClick={() => logout().then(() => navigate('/login'))}
          className="w-full text-center text-xs font-semibold text-slate-500 hover:text-[#0D1A33]"
        >
          Sign out and switch account
        </button>
      </div>
    </AuthShell>
  );
}

export function OnboardingPage() {
  const { auth, isLoading, refetchAuth, logout } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [gstEnabled, setGstEnabled] = useState(true);
  const [gstin, setGstin] = useState('');
  const [stateCode, setStateCode] = useState('27');
  const [city, setCity] = useState('');
  const [addressLine1, setAddressLine1] = useState('');
  const [phone, setPhone] = useState('');
  const [invoicePrefix, setInvoicePrefix] = useState('INV');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  if (isLoading) return <LoadingPanel label="Preparing business setup..." />;
  if (!auth?.authenticated) return <Navigate to="/login" replace />;
  if (auth.mfaRequired) return <Navigate to="/mfa" replace />;
  if (auth.user?.platformRole === 'SUPER_ADMIN') return <Navigate to="/super-admin" replace />;
  if (auth.user?.platformRole === 'ADMIN') return <Navigate to="/admin" replace />;
  if (auth.activeBusiness) return <Navigate to="/app" replace />;

  const handleGstinChange = (val: string) => {
    const upper = val.toUpperCase();
    setGstin(upper);
    const detected = extractStateFromGstin(upper);
    if (detected) setStateCode(detected.code);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (auth.csrfToken) {
        setCsrfToken(auth.csrfToken);
      }
      await api.post('/business/onboarding', {
        name,
        gstEnabled,
        gstin: gstEnabled && gstin.trim() ? gstin.trim() : undefined,
        stateCode,
        city,
        addressLine1,
        phone,
        invoicePrefix: invoicePrefix.trim(),
      });
      await refetchAuth();
      navigate('/app', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create workspace');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthShell
      title="Set Up Your Business"
      subtitle="Configure your isolated billing workspace to start issuing invoices"
    >
      <form onSubmit={submit} className="space-y-3.5">
        <div>
          <label
            htmlFor="onboarding-biz-name"
            className="block text-xs font-semibold text-slate-700"
          >
            Business / Trade Name
          </label>
          <div className="relative mt-1">
            <Building2 className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input
              id="onboarding-biz-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              placeholder="e.g. Nashik Precision Tech Pvt Ltd"
              className="w-full rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-sm"
            />
          </div>
        </div>

        <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-[#0D1A33]">
          <input
            type="checkbox"
            checked={gstEnabled}
            onChange={(e) => setGstEnabled(e.target.checked)}
            className="h-4 w-4 accent-[#FF6A2B]"
          />
          Enable GST Billing (CGST / SGST / IGST)
        </label>

        {gstEnabled && (
          <div>
            <label htmlFor="onboarding-gstin" className="block text-xs font-semibold text-slate-700">
              GSTIN (Optional)
            </label>
            <input
              id="onboarding-gstin"
              type="text"
              value={gstin}
              onChange={(e) => handleGstinChange(e.target.value)}
              maxLength={15}
              placeholder="27AABCN4821F1Z8"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm uppercase"
            />
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="onboarding-state" className="block text-xs font-semibold text-slate-700">
              State
            </label>
            <select
              id="onboarding-state"
              value={stateCode}
              onChange={(e) => setStateCode(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-sm"
            >
              {INDIAN_STATES.map((s) => (
                <option key={s.code} value={s.code}>
                  {s.code} - {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="onboarding-invoice-prefix"
              className="block text-xs font-semibold text-slate-700"
            >
              Invoice Prefix
            </label>
            <input
              id="onboarding-invoice-prefix"
              type="text"
              value={invoicePrefix}
              onChange={(e) => setInvoicePrefix(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))}
              minLength={2}
              maxLength={10}
              required
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm uppercase"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="onboarding-city" className="block text-xs font-semibold text-slate-700">
              City
            </label>
            <input
              id="onboarding-city"
              type="text"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Nashik"
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="onboarding-phone" className="block text-xs font-semibold text-slate-700">
              Phone
            </label>
            <input
              id="onboarding-phone"
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+91 98230..."
              className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div>
          <label htmlFor="onboarding-address" className="block text-xs font-semibold text-slate-700">
            Address
          </label>
          <input
            id="onboarding-address"
            type="text"
            value={addressLine1}
            onChange={(e) => setAddressLine1(e.target.value)}
            placeholder="Street / Industrial Area"
            className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        {error && <p className="text-xs font-medium text-rose-600">{error}</p>}

        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-xl bg-[#FF6A2B] py-2.5 text-sm font-semibold text-white hover:bg-[#e5581c]"
        >
          {loading ? 'Creating Workspace...' : 'Launch Billing Workspace'}
        </button>

        <button
          type="button"
          onClick={() => logout().then(() => navigate('/login'))}
          className="w-full text-center text-xs font-semibold text-slate-500 hover:text-[#0D1A33]"
        >
          Sign out and switch account
        </button>
      </form>
    </AuthShell>
  );
}
