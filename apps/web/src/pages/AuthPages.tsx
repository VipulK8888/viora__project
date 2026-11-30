import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { motion } from 'motion/react';
import {
  INDIAN_STATES,
  extractStateFromGstin,
} from '@viora/shared';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { api, setCsrfToken } from '../lib/api';
import { computeTotpCodeClient } from '../lib/totpPreview';
import { useAuth } from '../context/AuthContext';
import { BrandLogo } from '../components/BrandLogo';

function BigBrandLogo() {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      className="flex flex-col items-center text-center"
    >
      <div className="relative flex h-24 w-24 items-center justify-center rounded-2xl border border-white/15 bg-radial from-[#1E3A5F] to-[#0D1A33] shadow-2xl">
        <svg viewBox="0 0 32 32" className="h-14 w-14" fill="none" aria-hidden="true">
          <path
            d="M7 8.5L15.5 23.5L20 15.5"
            stroke="#8FB4E3"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M17.5 8.5L25 8.5L20.5 16.5"
            stroke="#FF6A2B"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      <div className="mt-6 font-display text-4xl font-extrabold tracking-tight text-white">
        Viora <span className="text-[#FF6A2B]">Bills</span>
      </div>
      <p className="mt-2 text-sm font-medium tracking-wide text-slate-400">
        Enterprise Billing & GST Suite
      </p>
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
  return (
    <div className="flex min-h-screen">
      {/* Left 50% split with big company logo */}
      <div className="relative hidden w-1/2 flex-col items-center justify-center overflow-hidden bg-[#0D1A33] p-12 text-white lg:flex">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(143,180,227,0.08)_0,transparent_70%)]" />
        <BigBrandLogo />
      </div>

      {/* Right 50% split with login form */}
      <div className="flex w-full flex-1 flex-col items-center justify-center bg-[#F4F7FB] p-6 sm:p-12 lg:w-1/2">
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
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [devToken, setDevToken] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.post<{ message: string; devVerifyToken?: string }>(
        '/auth/register',
        { name, email, phone, password },
      );
      if (res.devVerifyToken) {
        setDevToken(res.devVerifyToken);
      } else {
        navigate('/verify-email');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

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
              In production this link is sent via SMTP. Click below to verify immediately in local evaluation mode:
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
  const [status, setStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [msg, setMsg] = useState('');
  const attemptedTokenRef = useRef<string | null>(null);

  useEffect(() => {
    const t = params.get('token');
    if (t && attemptedTokenRef.current !== t) {
      attemptedTokenRef.current = t;
      api
        .post<{ message: string }>('/auth/verify-email', { token: t })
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
        <form onSubmit={handleManual} className="space-y-4">
          {msg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {msg}
            </div>
          )}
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
      )}
    </AuthShell>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sentMsg, setSentMsg] = useState('');
  const [devResetToken, setDevResetToken] = useState('');
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await api.post<{ message: string; devResetToken?: string }>(
        '/auth/forgot-password',
        { email },
      );
      setSentMsg(res.message);
      if (res.devResetToken) setDevResetToken(res.devResetToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed');
    }
  };

  return (
    <AuthShell title="Reset Password" subtitle="Request a secure password recovery link">
      {sentMsg ? (
        <div className="space-y-4 text-sm text-slate-700">
          <p>{sentMsg}</p>
          {devResetToken && (
            <Link
              to={`/reset-password?token=${devResetToken}`}
              className="inline-flex w-full items-center justify-center rounded-xl bg-[#FF6A2B] py-2.5 text-sm font-semibold text-white"
            >
              Open Reset Link (Dev Preview)
            </Link>
          )}
          <Link to="/login" className="block text-center text-xs font-bold text-[#0D1A33]">
            Back to Sign In
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Enter your account email"
            required
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          {error && <p className="text-xs text-rose-600">{error}</p>}
          <button
            type="submit"
            className="w-full rounded-xl bg-[#0D1A33] py-2.5 text-sm font-semibold text-white"
          >
            Send Reset Link
          </button>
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
              className="mx-auto h-40 w-40 rounded-lg border border-slate-200 bg-white p-2"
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
  const { refetchAuth } = useAuth();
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
      await api.post('/business/onboarding', {
        name,
        gstEnabled,
        gstin: gstEnabled && gstin ? gstin : undefined,
        stateCode,
        city,
        addressLine1,
        phone,
        invoicePrefix,
      });
      await refetchAuth();
      navigate('/app');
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
              onChange={(e) => setInvoicePrefix(e.target.value.toUpperCase())}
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
      </form>
    </AuthShell>
  );
}
