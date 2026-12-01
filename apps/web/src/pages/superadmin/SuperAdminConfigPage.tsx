import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { QrCode, Search, Sliders, Upload } from 'lucide-react';
import { api } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { LoadingPanel, PageEnter } from '../../components/ui';

export function SuperAdminConfigPage() {
  const qc = useQueryClient();
  const { refetchAuth } = useAuth();
  const [auditFilter, setAuditFilter] = useState('');
  const [errNotice, setErrNotice] = useState('');
  const [savedNotice, setSavedNotice] = useState('');
  const [qrVersion, setQrVersion] = useState(0);
  const [subForm, setSubForm] = useState({
    planName: 'Viora Pro',
    priceInr: '499.00',
    durationDays: '30',
    upiId: '',
  });

  const { data: settingsData, isLoading } = useQuery({
    queryKey: ['superadmin-settings'],
    queryFn: () =>
      api.get<{
        settings: Array<{
          key: string;
          valueJson: Record<string, unknown>;
          description: string | null;
          updatedAt: string;
        }>;
      }>('/superadmin/settings'),
  });

  const { data: auditData } = useQuery({
    queryKey: ['superadmin-audit', auditFilter],
    queryFn: () =>
      api.get<{
        events: Array<{
          id: string;
          action: string;
          actorEmail: string | null;
          actorRole: string | null;
          resourceType: string;
          ipAddress: string | null;
          createdAt: string;
        }>;
      }>(`/superadmin/audit?action=${encodeURIComponent(auditFilter)}`),
  });

  const { data: subConfigData } = useQuery({
    queryKey: ['superadmin-subscription-config'],
    queryFn: () =>
      api.get<{
        config: {
          planName: string;
          priceInr: string;
          durationDays: number;
          upiId: string | null;
          hasQrCode: boolean;
        };
      }>('/superadmin/subscription/config'),
  });

  useEffect(() => {
    if (subConfigData?.config) {
      setSubForm({
        planName: subConfigData.config.planName,
        priceInr: subConfigData.config.priceInr,
        durationDays: String(subConfigData.config.durationDays),
        upiId: subConfigData.config.upiId || '',
      });
    }
  }, [subConfigData]);

  const saveSubMutation = useMutation({
    mutationFn: () =>
      api.put('/superadmin/subscription/config', {
        planName: subForm.planName,
        priceInr: Number(subForm.priceInr),
        durationDays: Number(subForm.durationDays),
        upiId: subForm.upiId || null,
      }),
    onSuccess: () => {
      setErrNotice('');
      setSavedNotice('Subscription pricing configuration saved.');
      setTimeout(() => setSavedNotice(''), 3500);
      qc.invalidateQueries({ queryKey: ['superadmin-subscription-config'] });
    },
    onError: (err) => setErrNotice(err instanceof Error ? err.message : 'Failed to save pricing'),
  });

  const handleQrUpload = async (file: File) => {
    const fd = new FormData();
    fd.append('qr', file);
    try {
      setErrNotice('');
      await api.post('/superadmin/subscription/qr', fd);
      setQrVersion((v) => v + 1);
      setSavedNotice('Payment QR code updated.');
      setTimeout(() => setSavedNotice(''), 3500);
      qc.invalidateQueries({ queryKey: ['superadmin-subscription-config'] });
    } catch (err) {
      setErrNotice(err instanceof Error ? err.message : 'QR upload failed');
    }
  };

  const updateFlagsMutation = useMutation({
    mutationFn: (nextFlags: Record<string, unknown>) =>
      api.put('/superadmin/settings/feature_flags', { valueJson: nextFlags }),
    onSuccess: async () => {
      setErrNotice('');
      qc.invalidateQueries({ queryKey: ['superadmin-settings'] });
      await refetchAuth();
    },
    onError: (err) => setErrNotice(err instanceof Error ? err.message : 'Failed to update flags'),
  });

  if (isLoading) return <LoadingPanel label="Loading platform configuration..." />;

  const flagsSetting = settingsData?.settings.find((s) => s.key === 'feature_flags');
  const flags = (flagsSetting?.valueJson ?? {}) as Record<string, boolean>;

  const toggleFlag = (key: string) => {
    updateFlagsMutation.mutate({ ...flags, [key]: !flags[key] });
  };

  return (
    <PageEnter className="space-y-6">
      <div>
        <h1 className="font-display text-xl font-semibold text-[#0D1A33]">
          Platform Configuration & Immutable Audit Log
        </h1>
        <p className="mt-0.5 text-sm text-slate-500">
          Manage global feature flags, maintenance mode, and review append-only security events
        </p>
      </div>
      {errNotice && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700">
          {errNotice}
        </div>
      )}
      {savedNotice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-700">
          {savedNotice}
        </div>
      )}

      {/* Subscription Pricing & Payment QR (Super Admin Only) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-[#0D1A33]">
          <QrCode className="h-4 w-4 text-[#FF6A2B]" /> Subscription Pricing & Payment QR (Super Admin Only)
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Free users are capped at 10 bills/day. Paid users get unlimited bills. Only Super Admin can set price or change this payment QR.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveSubMutation.mutate();
            }}
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:col-span-2"
          >
            <div>
              <label htmlFor="sub-plan-name" className="block text-xs font-semibold text-slate-700">
                Plan Name *
              </label>
              <input
                id="sub-plan-name"
                type="text"
                required
                value={subForm.planName}
                onChange={(e) => setSubForm({ ...subForm, planName: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="sub-price-inr" className="block text-xs font-semibold text-slate-700">
                Subscription Price (₹) *
              </label>
              <input
                id="sub-price-inr"
                type="number"
                step="0.01"
                min="1"
                required
                value={subForm.priceInr}
                onChange={(e) => setSubForm({ ...subForm, priceInr: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="sub-duration" className="block text-xs font-semibold text-slate-700">
                Validity (Days) *
              </label>
              <input
                id="sub-duration"
                type="number"
                min="1"
                max="365"
                required
                value={subForm.durationDays}
                onChange={(e) => setSubForm({ ...subForm, durationDays: e.target.value })}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="sub-upi" className="block text-xs font-semibold text-slate-700">
                UPI ID (Optional)
              </label>
              <input
                id="sub-upi"
                type="text"
                value={subForm.upiId}
                onChange={(e) => setSubForm({ ...subForm, upiId: e.target.value })}
                placeholder="merchant@upi"
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={saveSubMutation.isPending}
                className="rounded-lg bg-[#0D1A33] px-4 py-2 text-xs font-semibold text-white hover:bg-[#16274a] disabled:opacity-50"
              >
                {saveSubMutation.isPending ? 'Saving...' : 'Save Subscription Price'}
              </button>
            </div>
          </form>

          <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-4 text-center">
            {subConfigData?.config.hasQrCode ? (
              <img
                src={`/api/v1/superadmin/subscription/qr?v=${qrVersion}`}
                alt="Subscription Payment QR"
                className="qr-light-surface h-36 w-36 rounded-lg border border-slate-200 bg-white object-contain p-1"
              />
            ) : (
              <div className="flex h-36 w-36 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white text-xs text-slate-400">
                No QR uploaded
              </div>
            )}
            <label className="mt-3 inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#FF6A2B] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#e5581c]">
              <Upload className="h-3.5 w-3.5" />
              {subConfigData?.config.hasQrCode ? 'Change Payment QR' : 'Upload Payment QR'}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleQrUpload(f);
                }}
              />
            </label>
          </div>
        </div>
      </div>

      {/* Feature Flags */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
        <h2 className="flex items-center gap-2 font-display text-base font-bold text-[#0D1A33]">
          <Sliders className="h-4 w-4 text-[#FF6A2B]" /> Feature Flags & Governance Controls
        </h2>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Object.entries(flags).map(([k, val]) => (
            <label
              key={k}
              className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs font-semibold text-[#0D1A33]"
            >
              <span>{k}</span>
              <input
                type="checkbox"
                checked={Boolean(val)}
                onChange={() => toggleFlag(k)}
                className="h-4 w-4 accent-[#FF6A2B]"
              />
            </label>
          ))}
        </div>
      </div>

      {/* Audit Log */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-6 py-4">
          <h2 className="font-display text-base font-bold text-[#0D1A33]">
            Immutable Security & Audit Events
          </h2>
          <div className="relative w-64">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={auditFilter}
              onChange={(e) => setAuditFilter(e.target.value)}
              placeholder="Filter by action..."
              className="w-full rounded-xl border border-slate-200 py-1.5 pl-8 pr-3 text-xs"
            />
          </div>
        </div>
        <div className="max-h-[460px] overflow-y-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3">Action</th>
                <th className="px-5 py-3">Actor & Role</th>
                <th className="px-5 py-3">Resource</th>
                <th className="px-5 py-3">IP</th>
                <th className="px-5 py-3 text-right">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {auditData?.events.map((ev) => (
                <tr key={ev.id}>
                  <td className="px-5 py-3 font-bold text-[#0D1A33]">{ev.action}</td>
                  <td className="px-5 py-3 text-slate-600">
                    {ev.actorEmail || 'System'} ({ev.actorRole || '-'})
                  </td>
                  <td className="px-5 py-3 text-slate-500">{ev.resourceType}</td>
                  <td className="px-5 py-3 text-slate-400">{ev.ipAddress || '-'}</td>
                  <td className="px-5 py-3 text-right text-slate-400">
                    {new Date(ev.createdAt).toLocaleString('en-IN')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </PageEnter>
  );
}
