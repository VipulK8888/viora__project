import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, registerReauthHandler, setCsrfToken } from '../lib/api';

export interface BusinessSettingsData {
  id: string;
  businessId: string;
  gstEnabled: boolean;
  gstin: string | null;
  pan: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  state: string;
  stateCode: string;
  pincode: string | null;
  logoPath: string | null;
  bankName: string | null;
  bankAccountNumber: string | null;
  bankIfsc: string | null;
  bankBranch: string | null;
  upiId: string | null;
  invoicePrefix: string;
  creditNotePrefix: string;
  receiptPrefix: string;
  financialYearRule: 'APRIL_MARCH' | 'CALENDAR';
  defaultDueDays: number;
  defaultTaxRate: string | number;
  taxInclusiveDefault: boolean;
  roundOffEnabled: boolean;
  invoiceTemplate: 'CLASSIC' | 'MODERN' | 'COMPACT';
  defaultTerms: string | null;
  defaultNotes: string | null;
}

export interface AuthMeResponse {
  authenticated: boolean;
  publicConfig?: {
    enableDemoQuickfill: boolean;
    enableMfa?: boolean;
    supabaseAuthEnabled?: boolean;
    enablePublicRegistration: boolean;
    maintenanceMode: boolean;
  };
  csrfToken?: string;
  mfaRequired?: boolean;
  mfaSetupRequired?: boolean;
  user?: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
    platformRole: 'USER' | 'ADMIN' | 'SUPER_ADMIN';
    status: string;
    mfaEnabled: boolean;
  };
  activeBusiness?: {
    id: string;
    name: string;
    status: 'ACTIVE' | 'SUSPENDED' | 'CLOSED';
    roleCode: string;
    settings: BusinessSettingsData | null;
  } | null;
  businesses?: Array<{
    businessId: string;
    businessName: string;
    status: 'ACTIVE' | 'SUSPENDED' | 'CLOSED';
    roleCode: string;
  }>;
  featureFlags?: Record<string, boolean>;
  unreadNotifications?: number;
}

interface AuthContextValue {
  auth: AuthMeResponse | undefined;
  isLoading: boolean;
  refetchAuth: () => Promise<void>;
  logout: () => Promise<void>;
  switchBusiness: (businessId: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [reauthOpen, setReauthOpen] = useState(false);
  const [reauthPassword, setReauthPassword] = useState('');
  const [reauthMfaCode, setReauthMfaCode] = useState('');
  const [reauthError, setReauthError] = useState('');
  const [reauthSubmitting, setReauthSubmitting] = useState(false);
  const reauthResolver = useRef<((ok: boolean) => void) | null>(null);
  const inFlightReauth = useRef<Promise<boolean> | null>(null);

  const { data, isLoading, refetch } = useQuery<AuthMeResponse>({
    queryKey: ['auth', 'me'],
    queryFn: async () => {
      const res = await api.get<AuthMeResponse>('/auth/me');
      if (res.csrfToken) {
        setCsrfToken(res.csrfToken);
      } else {
        setCsrfToken('');
      }
      return res;
    },
    staleTime: 30_000,
    retry: false,
  });

  useEffect(() => {
    registerReauthHandler(() => {
      if (inFlightReauth.current) {
        return inFlightReauth.current;
      }
      const p = new Promise<boolean>((resolve) => {
        reauthResolver.current = resolve;
        setReauthPassword('');
        setReauthMfaCode('');
        setReauthError('');
        setReauthOpen(true);
      }).finally(() => {
        inFlightReauth.current = null;
      });
      inFlightReauth.current = p;
      return p;
    });
    return () => registerReauthHandler(null);
  }, []);

  const handleReauthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setReauthSubmitting(true);
    setReauthError('');
    try {
      await api.post(
        '/auth/reauth',
        {
          ...(reauthPassword ? { password: reauthPassword } : {}),
          ...(reauthMfaCode ? { mfaCode: reauthMfaCode } : {}),
        },
        undefined,
      );
      setReauthOpen(false);
      reauthResolver.current?.(true);
      reauthResolver.current = null;
    } catch (err) {
      setReauthError(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setReauthSubmitting(false);
    }
  };

  const handleReauthCancel = () => {
    setReauthOpen(false);
    reauthResolver.current?.(false);
    reauthResolver.current = null;
  };

  const refetchAuth = async () => {
    await refetch();
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout', {});
    } finally {
      setCsrfToken('');
      queryClient.clear();
      await refetch();
    }
  };

  const switchBusiness = async (businessId: string) => {
    await api.post('/auth/switch-business', { businessId });
    queryClient.clear();
    await refetch();
  };

  return (
    <AuthContext.Provider value={{ auth: data, isLoading, refetchAuth, logout, switchBusiness }}>
      {children}
      {reauthOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="reauth-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-2xl">
            <h3 id="reauth-modal-title" className="font-display text-lg font-semibold text-[#0D1A33]">
              Confirm Privileged Identity
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              This governance action requires recent re-authentication. Enter your password or 6-digit authenticator code.
            </p>
            <form onSubmit={handleReauthSubmit} className="mt-4 space-y-3">
              <div>
                <label htmlFor="reauth-password" className="block text-xs font-medium text-slate-700">
                  Password
                </label>
                <input
                  id="reauth-password"
                  type="password"
                  value={reauthPassword}
                  onChange={(e) => setReauthPassword(e.target.value)}
                  placeholder="Enter password"
                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-[#0D1A33] focus:outline-none focus:ring-2 focus:ring-[#0D1A33]/10"
                />
              </div>
              {data?.user?.mfaEnabled && (
                <div>
                  <label htmlFor="reauth-mfa" className="block text-xs font-medium text-slate-700">
                    Or 6-digit Authenticator Code
                  </label>
                  <input
                    id="reauth-mfa"
                    type="text"
                    maxLength={6}
                    value={reauthMfaCode}
                    onChange={(e) => setReauthMfaCode(e.target.value)}
                    placeholder="000000"
                    className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums tracking-widest focus:border-[#0D1A33] focus:outline-none focus:ring-2 focus:ring-[#0D1A33]/10"
                  />
                </div>
              )}
              {reauthError && <p className="text-xs font-medium text-rose-600">{reauthError}</p>}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleReauthCancel}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={reauthSubmitting || (!reauthPassword && !reauthMfaCode)}
                  className="rounded-lg bg-[#FF6A2B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#e5581c] disabled:opacity-60"
                >
                  {reauthSubmitting ? 'Verifying...' : 'Confirm & Continue'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
