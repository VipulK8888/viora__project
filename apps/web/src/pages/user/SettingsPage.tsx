import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { INDIAN_STATES, extractStateFromGstin } from '@viora/shared';
import {
  CheckCircle2,
  Crown,
  Download,
  KeyRound,
  QrCode,
  Settings as SettingsIcon,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { LoadingPanel, Money, PageEnter, StatusBadge } from '../../components/ui';

type SettingsTab = 'profile' | 'tax' | 'bank' | 'templates' | 'staff' | 'subscription' | 'security';

async function prepareLogoFile(file: File): Promise<File> {
  if (file.size <= 1_500_000 && ['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    return file;
  }
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return file;
  }
  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Invalid image file'));
        image.src = objectUrl;
      });
      const maxDim = 512;
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round((img.width || maxDim) * scale));
      canvas.height = Math.max(1, Math.round((img.height || maxDim) * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return file;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png', 0.92));
      if (!blob) return file;
      const baseName = file.name.replace(/\.[^.]+$/, '') || 'logo';
      return new File([blob], `${baseName}.png`, { type: 'image/png' });
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return file;
  }
}

export function SettingsPage({ forcedTab }: { forcedTab?: SettingsTab } = {}) {
  const { auth, refetchAuth } = useAuth();
  const qc = useQueryClient();
  const [searchParams] = useSearchParams();
  const validTabs: SettingsTab[] = ['profile', 'tax', 'bank', 'templates', 'staff', 'subscription', 'security'];
  const requestedTab = forcedTab ?? (searchParams.get('tab') as SettingsTab | null) ?? 'profile';
  const [tab, setTab] = useState<SettingsTab>(
    validTabs.includes(requestedTab) ? requestedTab : 'profile',
  );
  const [savedNotice, setSavedNotice] = useState('');
  const [errNotice, setErrNotice] = useState('');
  const [logoVersion, setLogoVersion] = useState(0);
  const [logoUploading, setLogoUploading] = useState(false);
  const [logoLoadError, setLogoLoadError] = useState(false);

  useEffect(() => {
    const nextTab = forcedTab ?? (searchParams.get('tab') as SettingsTab | null);
    if (nextTab && validTabs.includes(nextTab)) {
      setTab(nextTab);
    } else if (!forcedTab && !nextTab) {
      setTab('profile');
    }
  }, [forcedTab, searchParams]);
  const [utrRef, setUtrRef] = useState('');
  const [subNotes, setSubNotes] = useState('');
  const [reEnrollData, setReEnrollData] = useState<{
    reEnrollToken: string;
    secretBase32: string;
    qrDataUrl: string;
  } | null>(null);

  const [form, setForm] = useState({
    name: '',
    legalName: '',
    gstEnabled: true,
    gstin: '',
    pan: '',
    phone: '',
    email: '',
    website: '',
    addressLine1: '',
    city: '',
    stateCode: '27',
    pincode: '',
    bankName: '',
    bankAccountNumber: '',
    bankIfsc: '',
    bankBranch: '',
    upiId: '',
    invoicePrefix: 'INV',
    creditNotePrefix: 'CN',
    receiptPrefix: 'RCP',
    financialYearRule: 'APRIL_MARCH' as 'APRIL_MARCH' | 'CALENDAR',
    defaultDueDays: 15,
    defaultTaxRate: 18,
    taxInclusiveDefault: false,
    roundOffEnabled: false,
    invoiceTemplate: 'CLASSIC' as 'CLASSIC' | 'MODERN' | 'COMPACT',
    defaultTerms: '',
    defaultNotes: '',
  });

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'MANAGER' | 'BILLING_STAFF' | 'ACCOUNTANT' | 'VIEWER'>('BILLING_STAFF');
  const [devInviteToken, setDevInviteToken] = useState('');
  const [privacyType, setPrivacyType] = useState<'DATA_EXPORT' | 'ACCOUNT_CLOSURE'>('DATA_EXPORT');
  const [privacyReason, setPrivacyReason] = useState('');
  const [mfaSetup, setMfaSetup] = useState<{ secretBase32: string; qrDataUrl: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');

  const { data: settingsRes, isLoading } = useQuery({
    queryKey: ['business-settings'],
    queryFn: () =>
      api.get<{
        business: {
          name: string;
          legalName: string | null;
          settings: typeof form & { logoPath: string | null };
        };
      }>('/business/settings'),
  });

  const isOwner = auth?.activeBusiness?.roleCode === 'OWNER';

  const { data: staffData } = useQuery({
    queryKey: ['staff-list'],
    queryFn: () =>
      api.get<{
        memberships: Array<{
          id: string;
          status: string;
          user: { id: string; name: string; email: string; lastLoginAt: string | null };
          role: { code: string; name: string };
        }>;
        invitations: Array<{
          id: string;
          email: string;
          expiresAt: string;
          role: { code: string; name: string };
        }>;
      }>('/business/staff'),
    enabled: isOwner && tab === 'staff',
  });

  const { data: privacyData } = useQuery({
    queryKey: ['privacy-requests'],
    queryFn: () =>
      api.get<{
        requests: Array<{
          id: string;
          type: string;
          status: string;
          reason: string;
          exportStorageKey: string | null;
          createdAt: string;
        }>;
      }>('/business/privacy-requests'),
    enabled: isOwner && tab === 'security',
  });

  const { data: sessionsData } = useQuery({
    queryKey: ['my-sessions'],
    queryFn: () =>
      api.get<{
        sessions: Array<{
          id: string;
          ipAddress: string | null;
          userAgent: string | null;
          createdAt: string;
          isCurrent: boolean;
        }>;
      }>('/auth/sessions'),
    enabled: tab === 'security',
  });

  useEffect(() => {
    if (settingsRes?.business) {
      const b = settingsRes.business;
      const s = b.settings;
      setForm({
        name: b.name || '',
        legalName: b.legalName || '',
        gstEnabled: s.gstEnabled,
        gstin: s.gstin || '',
        pan: s.pan || '',
        phone: s.phone || '',
        email: s.email || '',
        website: s.website || '',
        addressLine1: s.addressLine1 || '',
        city: s.city || '',
        stateCode: s.stateCode || '27',
        pincode: s.pincode || '',
        bankName: s.bankName || '',
        bankAccountNumber: s.bankAccountNumber || '',
        bankIfsc: s.bankIfsc || '',
        bankBranch: s.bankBranch || '',
        upiId: s.upiId || '',
        invoicePrefix: s.invoicePrefix || 'INV',
        creditNotePrefix: s.creditNotePrefix || 'CN',
        receiptPrefix: s.receiptPrefix || 'RCP',
        financialYearRule: s.financialYearRule || 'APRIL_MARCH',
        defaultDueDays: Number(s.defaultDueDays ?? 15),
        defaultTaxRate: Number(s.defaultTaxRate ?? 18),
        taxInclusiveDefault: s.taxInclusiveDefault,
        roundOffEnabled: s.roundOffEnabled,
        invoiceTemplate: s.invoiceTemplate || 'CLASSIC',
        defaultTerms: s.defaultTerms || '',
        defaultNotes: s.defaultNotes || '',
      });
    }
  }, [settingsRes]);

  const saveMutation = useMutation({
    mutationFn: () =>
      api.put('/business/settings', {
        ...form,
        gstin: form.gstin || null,
        pan: form.pan || null,
        bankIfsc: form.bankIfsc || null,
        email: form.email || null,
      }),
    onSuccess: async () => {
      setErrNotice('');
      setSavedNotice('Business settings saved. Past issued invoices remain preserved.');
      await refetchAuth();
      qc.invalidateQueries({ queryKey: ['business-settings'] });
      setTimeout(() => setSavedNotice(''), 4000);
    },
    onError: (err) => setErrNotice(err instanceof Error ? err.message : 'Save failed'),
  });

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0];
    e.target.value = '';
    if (!rawFile) return;
    setErrNotice('');
    setSavedNotice('');
    setLogoUploading(true);
    try {
      const preparedFile = await prepareLogoFile(rawFile);
      const fd = new FormData();
      fd.append('logo', preparedFile);
      await api.post('/business/settings/logo', fd);
      setLogoLoadError(false);
      setLogoVersion((v) => v + 1);
      setSavedNotice('Business logo updated!');
      await qc.invalidateQueries({ queryKey: ['business-settings'] });
      await refetchAuth();
    } catch (err) {
      setErrNotice(err instanceof Error ? err.message : 'Logo upload failed');
    } finally {
      setLogoUploading(false);
    }
  };

  const handleLogoRemove = async () => {
    setErrNotice('');
    setSavedNotice('');
    setLogoUploading(true);
    try {
      await api.delete('/business/settings/logo');
      setLogoLoadError(false);
      setLogoVersion((v) => v + 1);
      setSavedNotice('Business logo removed.');
      await qc.invalidateQueries({ queryKey: ['business-settings'] });
      await refetchAuth();
    } catch (err) {
      setErrNotice(err instanceof Error ? err.message : 'Failed to remove logo');
    } finally {
      setLogoUploading(false);
    }
  };

  const inviteStaffMutation = useMutation({
    mutationFn: () => api.post<{ devInviteToken?: string }>('/business/staff/invite', { email: inviteEmail, roleCode: inviteRole }),
    onSuccess: (res) => {
      setInviteEmail('');
      if (res.devInviteToken) setDevInviteToken(res.devInviteToken);
      qc.invalidateQueries({ queryKey: ['staff-list'] });
    },
    onError: (err) => setErrNotice(err instanceof Error ? err.message : 'Invite failed'),
  });

  const staffStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'ACTIVE' | 'REVOKED' }) =>
      api.patch(`/business/staff/${id}`, { status }),
    onSuccess: () => {
      setErrNotice('');
      qc.invalidateQueries({ queryKey: ['staff-list'] });
    },
    onError: (err) => setErrNotice(err instanceof Error ? err.message : 'Staff update failed'),
  });

  const mfaSetupMutation = useMutation({
    mutationFn: () =>
      api.post<{ secretBase32: string; qrDataUrl: string }>('/auth/mfa/setup', {}),
    onSuccess: (s) => {
      setErrNotice('');
      setMfaSetup(s);
    },
    onError: (err) => setErrNotice(err instanceof Error ? err.message : 'MFA setup failed'),
  });

  const mfaEnableMutation = useMutation({
    mutationFn: (code: string) => api.post('/auth/mfa/enable', { code }),
    onSuccess: async () => {
      setErrNotice('');
      setMfaSetup(null);
      setMfaCode('');
      setSavedNotice('Two-Factor Authentication enabled.');
      await refetchAuth();
    },
    onError: (err) => setErrNotice(err instanceof Error ? err.message : 'MFA verification failed'),
  });

  const mfaReEnrollStartMutation = useMutation({
    mutationFn: () =>
      api.post<{ reEnrollToken: string; secretBase32: string; qrDataUrl: string }>(
        '/auth/mfa/re-enroll/start',
        {},
      ),
    onSuccess: (res) => {
      setErrNotice('');
      setMfaCode('');
      setReEnrollData(res);
    },
    onError: (err) => setErrNotice(err instanceof Error ? err.message : 'MFA rotation start failed'),
  });

  const mfaReEnrollConfirmMutation = useMutation({
    mutationFn: (payload: { reEnrollToken: string; code: string }) =>
      api.post('/auth/mfa/re-enroll/confirm', payload),
    onSuccess: async () => {
      setErrNotice('');
      setReEnrollData(null);
      setMfaCode('');
      setSavedNotice('Authenticator MFA rotated successfully.');
      await refetchAuth();
    },
    onError: (err) => setErrNotice(err instanceof Error ? err.message : 'MFA rotation confirmation failed'),
  });

  const revokeSessionMutation = useMutation({
    mutationFn: (sessionId: string) => api.delete(`/auth/sessions/${sessionId}`),
    onSuccess: () => {
      setErrNotice('');
      qc.invalidateQueries({ queryKey: ['my-sessions'] });
    },
    onError: (err) => setErrNotice(err instanceof Error ? err.message : 'Session revocation failed'),
  });

  const privacyMutation = useMutation({
    mutationFn: () =>
      api.post('/business/privacy-requests', {
        type: privacyType,
        reason: privacyReason,
      }),
    onSuccess: () => {
      setErrNotice('');
      setPrivacyReason('');
      setSavedNotice('Privacy request submitted.');
      qc.invalidateQueries({ queryKey: ['privacy-requests'] });
    },
    onError: (err) => setErrNotice(err instanceof Error ? err.message : 'Privacy request failed'),
  });

  const { data: subData } = useQuery({
    queryKey: ['business-subscription'],
    queryFn: () =>
      api.get<{
        subscription: {
          plan: 'FREE' | 'PAID';
          expiresAt: string | null;
          issuedToday: number;
          dailyLimit: number | null;
          remainingToday: number | null;
        };
        offer: {
          planName: string;
          priceInr: string;
          durationDays: number;
          upiId: string | null;
          hasQrCode: boolean;
        };
        payments: Array<{
          id: string;
          amount: string;
          durationDays: number;
          utrReference: string;
          status: string;
          reviewNote: string | null;
          createdAt: string;
        }>;
      }>('/business/subscription'),
    enabled: tab === 'subscription',
  });

  const submitSubPaymentMutation = useMutation({
    mutationFn: () =>
      api.post('/business/subscription/payments', {
        utrReference: utrRef,
        notes: subNotes || null,
      }),
    onSuccess: () => {
      setErrNotice('');
      setUtrRef('');
      setSubNotes('');
      setSavedNotice('Payment reference submitted! Admin will verify and activate your Paid plan.');
      qc.invalidateQueries({ queryKey: ['business-subscription'] });
    },
    onError: (err) => setErrNotice(err instanceof Error ? err.message : 'Submission failed'),
  });

  if (isLoading) return <LoadingPanel label="Loading business settings..." />;

  const tabs: Array<[SettingsTab, string]> = [
    ['profile', 'Profile & Logo'],
    ['tax', 'GST & Numbering'],
    ['bank', 'Bank & UPI'],
    ['templates', 'Invoice Templates'],
    ...(isOwner ? ([['staff', 'Staff & Roles']] as Array<[SettingsTab, string]>) : []),
    ['subscription', 'Purchase Subscription'],
    ['security', 'Security & Privacy'],
  ];

  const isStandaloneSubscription = forcedTab === 'subscription';

  return (
    <PageEnter className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-semibold text-[#0D1A33]">
            {isStandaloneSubscription ? 'Purchase Subscription' : 'Business Settings'}
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            {isStandaloneSubscription
              ? 'View your daily invoice quota, scan the official payment QR, and submit UTR verification to unlock unlimited billing'
              : 'Configure company identity, GST numbering, templates, team access, and account security'}
          </p>
        </div>
        {isStandaloneSubscription && (
          <Link
            to="/app/settings"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#0D1A33] hover:bg-slate-50"
          >
            <SettingsIcon className="h-3.5 w-3.5 text-[#FF6A2B]" />
            Business Settings
          </Link>
        )}
      </div>

      {savedNotice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800">
          <CheckCircle2 className="h-4 w-4" /> {savedNotice}
        </div>
      )}
      {errNotice && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700">
          {errNotice}
        </div>
      )}

      {!isStandaloneSubscription && (
        <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
          {tabs.map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
                tab === k
                  ? 'bg-[#0D1A33] text-white'
                  : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {(tab === 'profile' || tab === 'tax' || tab === 'bank' || tab === 'templates') && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
          className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
        >
          {tab === 'profile' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div
                  className={`flex h-16 w-16 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white ${
                    settingsRes?.business.settings.logoPath && !logoLoadError ? 'qr-light-surface' : ''
                  }`}
                >
                  {settingsRes?.business.settings.logoPath && !logoLoadError ? (
                    <img
                      src={`/api/v1/business/settings/logo?v=${encodeURIComponent(settingsRes.business.settings.logoPath)}&r=${logoVersion}`}
                      alt="Logo"
                      onError={() => setLogoLoadError(true)}
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <span className="text-[10px] font-bold text-slate-400">NO LOGO</span>
                  )}
                </div>
                <div>
                  <div className="text-xs font-bold text-[#0D1A33]">Company Logo</div>
                  <p className="text-[11px] text-slate-500">
                    PNG, JPEG, or WebP up to 4 MB (large images auto-optimize; shown on invoices & PDFs)
                  </p>
                  {isOwner && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#0D1A33] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#16274a]">
                        <Upload className="h-3.5 w-3.5 text-[#FF6A2B]" />
                        {logoUploading
                          ? 'Uploading...'
                          : settingsRes?.business.settings.logoPath
                            ? 'Change Logo'
                            : 'Upload Logo'}
                        <input
                          type="file"
                          disabled={logoUploading}
                          accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
                          className="hidden"
                          onChange={handleLogoUpload}
                        />
                      </label>
                      {settingsRes?.business.settings.logoPath && (
                        <button
                          type="button"
                          disabled={logoUploading}
                          onClick={handleLogoRemove}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Remove
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="biz-trade-name" className="block text-xs font-semibold text-slate-700">
                    Trade Name *
                  </label>
                  <input
                    id="biz-trade-name"
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="biz-legal-name" className="block text-xs font-semibold text-slate-700">
                    Legal Name
                  </label>
                  <input
                    id="biz-legal-name"
                    type="text"
                    value={form.legalName}
                    onChange={(e) => setForm({ ...form, legalName: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="biz-phone" className="block text-xs font-semibold text-slate-700">
                    Phone
                  </label>
                  <input
                    id="biz-phone"
                    type="text"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="biz-email" className="block text-xs font-semibold text-slate-700">
                    Business Email
                  </label>
                  <input
                    id="biz-email"
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor="biz-address-line1"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Address Line 1
                  </label>
                  <input
                    id="biz-address-line1"
                    type="text"
                    value={form.addressLine1}
                    onChange={(e) => setForm({ ...form, addressLine1: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="biz-city" className="block text-xs font-semibold text-slate-700">
                      City
                    </label>
                    <input
                      id="biz-city"
                      type="text"
                      value={form.city}
                      onChange={(e) => setForm({ ...form, city: e.target.value })}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="biz-pincode" className="block text-xs font-semibold text-slate-700">
                      Pincode
                    </label>
                    <input
                      id="biz-pincode"
                      type="text"
                      value={form.pincode}
                      onChange={(e) => setForm({ ...form, pincode: e.target.value })}
                      className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="biz-home-state" className="block text-xs font-semibold text-slate-700">
                    Home State
                  </label>
                  <select
                    id="biz-home-state"
                    value={form.stateCode}
                    onChange={(e) => setForm({ ...form, stateCode: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                  >
                    {INDIAN_STATES.map((s) => (
                      <option key={s.code} value={s.code}>
                        {s.code} - {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          )}

          {tab === 'tax' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="col-span-full flex items-center gap-2 rounded-xl bg-slate-50 p-3 text-xs font-bold text-[#0D1A33]">
                <input
                  type="checkbox"
                  checked={form.gstEnabled}
                  onChange={(e) => setForm({ ...form, gstEnabled: e.target.checked })}
                  className="h-4 w-4 accent-[#FF6A2B]"
                />
                Enable GST Mode (Calculates CGST/SGST & IGST on new invoices)
              </label>

              <div>
                <label htmlFor="biz-gstin" className="block text-xs font-semibold text-slate-700">
                  GSTIN
                </label>
                <input
                  id="biz-gstin"
                  type="text"
                  maxLength={15}
                  value={form.gstin}
                  onChange={(e) => {
                    const v = e.target.value.toUpperCase();
                    const detected = extractStateFromGstin(v);
                    setForm({
                      ...form,
                      gstin: v,
                      stateCode: detected ? detected.code : form.stateCode,
                    });
                  }}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm uppercase"
                />
              </div>
              <div>
                <label htmlFor="biz-pan" className="block text-xs font-semibold text-slate-700">
                  PAN
                </label>
                <input
                  id="biz-pan"
                  type="text"
                  maxLength={10}
                  value={form.pan}
                  onChange={(e) => setForm({ ...form, pan: e.target.value.toUpperCase() })}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm uppercase"
                />
              </div>
              <div>
                <label
                  htmlFor="biz-invoice-prefix"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Invoice Prefix
                </label>
                <input
                  id="biz-invoice-prefix"
                  type="text"
                  value={form.invoicePrefix}
                  onChange={(e) => setForm({ ...form, invoicePrefix: e.target.value.toUpperCase() })}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm uppercase"
                />
              </div>
              <div>
                <label htmlFor="biz-fy-rule" className="block text-xs font-semibold text-slate-700">
                  Financial Year Rule
                </label>
                <select
                  id="biz-fy-rule"
                  value={form.financialYearRule}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      financialYearRule: e.target.value as 'APRIL_MARCH' | 'CALENDAR',
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="APRIL_MARCH">Indian FY (April – March)</option>
                  <option value="CALENDAR">Calendar Year (Jan – Dec)</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="biz-default-due-days"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Default Due Days
                </label>
                <input
                  id="biz-default-due-days"
                  type="number"
                  min="0"
                  max="365"
                  value={form.defaultDueDays}
                  onChange={(e) => setForm({ ...form, defaultDueDays: Number(e.target.value) })}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex flex-col justify-center gap-2 pt-2 text-xs font-semibold text-[#0D1A33]">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={form.taxInclusiveDefault}
                    onChange={(e) => setForm({ ...form, taxInclusiveDefault: e.target.checked })}
                    className="h-4 w-4 accent-[#FF6A2B]"
                  />
                  Default to Tax-Inclusive Pricing
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={form.roundOffEnabled}
                    onChange={(e) => setForm({ ...form, roundOffEnabled: e.target.checked })}
                    className="h-4 w-4 accent-[#FF6A2B]"
                  />
                  Enable Automatic Round-Off on Invoices
                </label>
              </div>
              <div className="col-span-full">
                <label
                  htmlFor="biz-default-terms"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Default Invoice Terms & Conditions
                </label>
                <textarea
                  id="biz-default-terms"
                  rows={3}
                  value={form.defaultTerms}
                  onChange={(e) => setForm({ ...form, defaultTerms: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
          )}

          {tab === 'bank' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="biz-bank-name" className="block text-xs font-semibold text-slate-700">
                  Bank Name
                </label>
                <input
                  id="biz-bank-name"
                  type="text"
                  value={form.bankName}
                  onChange={(e) => setForm({ ...form, bankName: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label
                  htmlFor="biz-bank-account"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Account Number
                </label>
                <input
                  id="biz-bank-account"
                  type="text"
                  value={form.bankAccountNumber}
                  onChange={(e) => setForm({ ...form, bankAccountNumber: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="biz-bank-ifsc" className="block text-xs font-semibold text-slate-700">
                  IFSC Code
                </label>
                <input
                  id="biz-bank-ifsc"
                  type="text"
                  value={form.bankIfsc}
                  onChange={(e) => setForm({ ...form, bankIfsc: e.target.value.toUpperCase() })}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm uppercase"
                />
              </div>
              <div>
                <label
                  htmlFor="biz-bank-branch"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Branch
                </label>
                <input
                  id="biz-bank-branch"
                  type="text"
                  value={form.bankBranch}
                  onChange={(e) => setForm({ ...form, bankBranch: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="biz-upi-id" className="block text-xs font-semibold text-slate-700">
                  UPI ID (Shown on Invoices)
                </label>
                <input
                  id="biz-upi-id"
                  type="text"
                  value={form.upiId}
                  onChange={(e) => setForm({ ...form, upiId: e.target.value })}
                  placeholder="yourbusiness@hdfcbank"
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
          )}

          {tab === 'templates' && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {(
                [
                  ['CLASSIC', 'Classic Navy', 'Clean white header with crisp Sunset Orange rule.'],
                  ['MODERN', 'Modern Executive', 'Full Midnight Navy header banner with bold accents.'],
                  ['COMPACT', 'Compact Density', 'Tight line spacing ideal for multi-item bills.'],
                ] as const
              ).map(([tpl, title, desc]) => (
                <button
                  key={tpl}
                  type="button"
                  onClick={() => setForm({ ...form, invoiceTemplate: tpl })}
                  className={`rounded-2xl border p-4 text-left transition ${
                    form.invoiceTemplate === tpl
                      ? 'border-[#FF6A2B] bg-orange-50/40 ring-2 ring-[#FF6A2B]/30'
                      : 'border-slate-200 hover:border-[#8FB4E3]'
                  }`}
                >
                  <div className="font-display text-sm font-bold text-[#0D1A33]">{title}</div>
                  <p className="mt-1 text-xs text-slate-500">{desc}</p>
                </button>
              ))}
            </div>
          )}

          {isOwner && (
            <div className="mt-6 flex justify-end border-t border-slate-100 pt-4">
              <button
                type="submit"
                disabled={saveMutation.isPending}
                className="rounded-xl bg-[#FF6A2B] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#e5581c]"
              >
                {saveMutation.isPending ? 'Saving...' : 'Save Settings'}
              </button>
            </div>
          )}
        </form>
      )}

      {/* Staff Tab */}
      {tab === 'staff' && isOwner && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <h3 className="font-display text-base font-bold text-[#0D1A33]">Invite Staff Member</h3>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                inviteStaffMutation.mutate();
              }}
              className="mt-3 flex flex-wrap gap-3"
            >
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="staff@company.in"
                className="min-w-60 flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <select
                value={inviteRole}
                onChange={(e) =>
                  setInviteRole(
                    e.target.value as 'MANAGER' | 'BILLING_STAFF' | 'ACCOUNTANT' | 'VIEWER',
                  )
                }
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="MANAGER">Manager</option>
                <option value="BILLING_STAFF">Billing Executive</option>
                <option value="ACCOUNTANT">Accountant</option>
                <option value="VIEWER">Read-Only Viewer</option>
              </select>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF6A2B] px-4 py-2 text-sm font-semibold text-white"
              >
                <UserPlus className="h-4 w-4" /> Send Invite
              </button>
            </form>
            {devInviteToken && (
              <div className="mt-3 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-900">
                Dev Invite Link Ready: <code>/accept-invite?token={devInviteToken}</code>
              </div>
            )}
          </div>

          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-5 py-3">Member</th>
                  <th className="px-5 py-3">Role</th>
                  <th className="px-5 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Manage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {staffData?.memberships.map((m) => (
                  <tr key={m.id}>
                    <td className="px-5 py-3.5">
                      <div className="font-bold text-[#0D1A33]">{m.user.name}</div>
                      <div className="text-[11px] text-slate-500">{m.user.email}</div>
                    </td>
                    <td className="px-5 py-3.5 font-semibold">{m.role.name}</td>
                    <td className="px-5 py-3.5">
                      <StatusBadge status={m.status} />
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      {m.role.code !== 'OWNER' && (
                        <button
                          type="button"
                          disabled={staffStatusMutation.isPending}
                          onClick={() =>
                            staffStatusMutation.mutate({
                              id: m.id,
                              status: m.status === 'ACTIVE' ? 'REVOKED' : 'ACTIVE',
                            })
                          }
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                        >
                          {m.status === 'ACTIVE' ? 'Revoke Access' : 'Restore Access'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Plan & Subscription Tab */}
      {tab === 'subscription' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 font-display text-base font-bold text-[#0D1A33]">
                <Crown className="h-4 w-4 text-[#FF6A2B]" /> Current Plan & Daily Quota
              </h3>
              <StatusBadge
                status={subData?.subscription.plan === 'PAID' ? 'APPROVED' : 'DRAFT'}
                label={subData?.subscription.plan || 'FREE'}
              />
            </div>

            {subData ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs">
                {subData.subscription.plan === 'PAID' ? (
                  <p className="font-semibold text-emerald-700">
                    Unlimited daily bills active
                    {subData.subscription.expiresAt
                      ? ` until ${new Date(subData.subscription.expiresAt).toLocaleDateString('en-IN')}`
                      : ''}
                    .
                  </p>
                ) : (
                  <div className="space-y-1">
                    <p className="font-semibold text-[#0D1A33]">
                      Free Plan: {subData.subscription.issuedToday} / {subData.subscription.dailyLimit} bills issued today
                    </p>
                    <p className="text-slate-500">
                      Remaining today: <strong>{subData.subscription.remainingToday}</strong> bills. Upgrade to{' '}
                      <strong>{subData.offer.planName}</strong> for unlimited daily bills.
                    </p>
                  </div>
                )}
              </div>
            ) : (
              <LoadingPanel label="Loading subscription details..." />
            )}

            {subData?.payments && subData.payments.length > 0 && (
              <div>
                <h4 className="mb-2 text-xs font-bold uppercase text-slate-500">
                  Subscription Payment History
                </h4>
                <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-xs">
                  {subData.payments.map((p) => (
                    <div key={p.id} className="flex items-center justify-between px-3 py-2.5">
                      <div>
                        <div className="font-semibold text-[#0D1A33]">
                          <Money value={p.amount} /> • UTR: <span className="font-mono">{p.utrReference}</span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {new Date(p.createdAt).toLocaleDateString('en-IN')}
                          {p.reviewNote ? ` • ${p.reviewNote}` : ''}
                        </div>
                      </div>
                      <StatusBadge
                        status={p.status === 'VERIFIED' ? 'APPROVED' : p.status}
                        label={p.status}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <h3 className="flex items-center gap-2 font-display text-base font-bold text-[#0D1A33]">
              <QrCode className="h-4 w-4 text-[#FF6A2B]" /> Upgrade to {subData?.offer.planName || 'Viora Pro'}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Scan the official Viora payment QR below, complete payment, and submit your UTR reference for Admin verification.
            </p>

            {subData && (
              <div className="mt-4 flex flex-col items-center rounded-xl border border-slate-200 bg-slate-50 p-4 text-center">
                <div className="text-lg font-bold text-[#0D1A33]">
                  <Money value={subData.offer.priceInr} />{' '}
                  <span className="text-xs font-normal text-slate-500">
                    / {subData.offer.durationDays} days (Unlimited bills)
                  </span>
                </div>
                {subData.offer.upiId && (
                  <div className="mt-1 text-xs font-medium text-slate-600">
                    UPI ID: <code className="font-bold text-[#0D1A33]">{subData.offer.upiId}</code>
                  </div>
                )}
                {subData.offer.hasQrCode ? (
                  <img
                    src="/api/v1/business/subscription/qr"
                    alt="Subscription Payment QR Code"
                    className="qr-light-surface mt-3 h-48 w-48 rounded-xl border border-slate-200 bg-white object-contain p-2 shadow-xs"
                  />
                ) : (
                  <div className="mt-3 flex h-40 w-40 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white p-3 text-xs text-slate-400">
                    Payment QR not yet configured by Super Admin
                  </div>
                )}
              </div>
            )}

            {isOwner && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitSubPaymentMutation.mutate();
                }}
                className="mt-4 space-y-3"
              >
                <div>
                  <label htmlFor="sub-utr" className="block text-xs font-semibold text-slate-700">
                    UTR / Transaction Reference *
                  </label>
                  <input
                    id="sub-utr"
                    type="text"
                    required
                    minLength={4}
                    value={utrRef}
                    onChange={(e) => setUtrRef(e.target.value)}
                    placeholder="e.g. 432198765432"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="sub-notes" className="block text-xs font-semibold text-slate-700">
                    Notes (Optional)
                  </label>
                  <input
                    id="sub-notes"
                    type="text"
                    value={subNotes}
                    onChange={(e) => setSubNotes(e.target.value)}
                    placeholder="Paid via GPay / PhonePe"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={submitSubPaymentMutation.isPending}
                  className="w-full rounded-lg bg-[#FF6A2B] px-4 py-2 text-sm font-semibold text-white hover:bg-[#e5581c] disabled:opacity-50"
                >
                  {submitSubPaymentMutation.isPending
                    ? 'Submitting...'
                    : 'Submit Payment for Admin Verification'}
                </button>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Security & Privacy Tab */}
      {tab === 'security' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <h3 className="flex items-center gap-2 font-display text-base font-bold text-[#0D1A33]">
              <ShieldCheck className="h-4 w-4 text-[#FF6A2B]" />
              Account Security & Sessions
            </h3>
            {auth?.publicConfig?.enableMfa ? (
              auth?.user?.mfaEnabled ? (
                <div className="mt-3 space-y-3">
                  <p className="text-xs font-semibold text-emerald-700">
                    Two-Factor Authentication (TOTP) is enabled on your account.
                  </p>
                  {!reEnrollData ? (
                    <button
                      type="button"
                      disabled={mfaReEnrollStartMutation.isPending}
                      onClick={() => mfaReEnrollStartMutation.mutate()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#0D1A33] hover:bg-slate-50 disabled:opacity-50"
                    >
                      <KeyRound className="h-3.5 w-3.5 text-[#FF6A2B]" />
                      {mfaReEnrollStartMutation.isPending ? 'Starting...' : 'Rotate Authenticator MFA'}
                    </button>
                  ) : (
                    <div className="space-y-3 rounded-xl bg-slate-50 p-3">
                      <p className="text-xs text-slate-600">
                        Scan the new QR code and enter the 6-digit code to atomically replace your authenticator secret.
                      </p>
                      <img src={reEnrollData.qrDataUrl} alt="New MFA QR" className="qr-light-surface h-32 w-32 rounded-lg bg-white p-1" />
                      <code className="block text-xs font-bold">{reEnrollData.secretBase32}</code>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={mfaCode}
                          onChange={(e) => setMfaCode(e.target.value)}
                          placeholder="6-digit code"
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                        />
                        <button
                          type="button"
                          disabled={mfaReEnrollConfirmMutation.isPending}
                          onClick={() =>
                            mfaReEnrollConfirmMutation.mutate({
                              reEnrollToken: reEnrollData.reEnrollToken,
                              code: mfaCode,
                            })
                          }
                          className="rounded-lg bg-[#FF6A2B] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                        >
                          {mfaReEnrollConfirmMutation.isPending ? 'Confirming...' : 'Confirm Rotation'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="mt-3 space-y-3">
                  <p className="text-xs text-slate-600">
                    Add an authenticator app for extra sign-in protection.
                  </p>
                  {!mfaSetup ? (
                    <button
                      type="button"
                      disabled={mfaSetupMutation.isPending}
                      onClick={() => mfaSetupMutation.mutate()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#0D1A33] px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                    >
                      <KeyRound className="h-3.5 w-3.5 text-[#FF6A2B]" />
                      {mfaSetupMutation.isPending ? 'Preparing...' : 'Setup Authenticator MFA'}
                    </button>
                  ) : (
                    <div className="space-y-3 rounded-xl bg-slate-50 p-3">
                      <img src={mfaSetup.qrDataUrl} alt="MFA QR" className="qr-light-surface h-32 w-32 rounded-lg bg-white p-1" />
                      <code className="block text-xs font-bold">{mfaSetup.secretBase32}</code>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={mfaCode}
                          onChange={(e) => setMfaCode(e.target.value)}
                          placeholder="6-digit code"
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                        />
                        <button
                          type="button"
                          disabled={mfaEnableMutation.isPending}
                          onClick={() => mfaEnableMutation.mutate(mfaCode)}
                          className="rounded-lg bg-[#FF6A2B] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                        >
                          {mfaEnableMutation.isPending ? 'Enabling...' : 'Enable MFA'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )
            ) : (
              <p className="mt-2 text-xs text-slate-600">
                Email and password authentication is active. Manage your active login sessions below.
              </p>
            )}

            <h4 className="mt-6 text-xs font-bold uppercase text-slate-500">Active Sessions</h4>
            <div className="mt-2 divide-y divide-slate-100 text-xs">
              {sessionsData?.sessions.map((s) => (
                <div key={s.id} className="flex items-center justify-between py-2">
                  <div>
                    <div className="font-semibold text-[#0D1A33]">
                      {s.ipAddress} {s.isCurrent ? '(Current Device)' : ''}
                    </div>
                    <div className="max-w-xs truncate text-[11px] text-slate-400">{s.userAgent}</div>
                  </div>
                  {!s.isCurrent && (
                    <button
                      type="button"
                      disabled={revokeSessionMutation.isPending}
                      onClick={() => revokeSessionMutation.mutate(s.id)}
                      aria-label="Revoke session"
                      className="text-rose-600 hover:underline disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {isOwner && (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <h3 className="font-display text-base font-bold text-[#0D1A33]">
                Privacy, Data Export & Closure
              </h3>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  privacyMutation.mutate();
                }}
                className="mt-3 space-y-3"
              >
                <select
                  value={privacyType}
                  onChange={(e) =>
                    setPrivacyType(e.target.value as 'DATA_EXPORT' | 'ACCOUNT_CLOSURE')
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="DATA_EXPORT">Request Full JSON Data Export</option>
                  <option value="ACCOUNT_CLOSURE">Request Account Closure (Retention Review)</option>
                </select>
                <input
                  type="text"
                  required
                  minLength={5}
                  value={privacyReason}
                  onChange={(e) => setPrivacyReason(e.target.value)}
                  placeholder="Reason for request..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-[#0D1A33] px-4 py-2 text-xs font-semibold text-white"
                >
                  Submit Request
                </button>
              </form>

              <div className="mt-4 divide-y divide-slate-100 text-xs">
                {privacyData?.requests.map((r) => (
                  <div key={r.id} className="flex items-center justify-between py-2.5">
                    <div>
                      <div className="font-bold text-[#0D1A33]">{r.type.replace(/_/g, ' ')}</div>
                      <div className="text-[11px] text-slate-500">{r.reason}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge status={r.status} />
                      {r.exportStorageKey && (
                        <a
                          href={`/api/v1/business/privacy-requests/${r.id}/download`}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#FF6A2B] px-2.5 py-1 text-[11px] font-semibold text-white"
                        >
                          <Download className="h-3 w-3" /> JSON
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </PageEnter>
  );
}
