import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import { api } from '../../lib/api';
import { LoadingPanel, PageEnter, StatusBadge } from '../../components/ui';

export function SuperAdminAccessPage() {
  const qc = useQueryClient();
  const [inviteEmail, setInviteEmail] = useState('');
  const [devToken, setDevToken] = useState('');
  const [createForm, setCreateForm] = useState({ name: '', email: '', password: '' });
  const [createdNotice, setCreatedNotice] = useState('');
  const [errNotice, setErrNotice] = useState('');

  const { data: adminsData, isLoading } = useQuery({
    queryKey: ['superadmin-admins'],
    queryFn: () =>
      api.get<{
        admins: Array<{
          id: string;
          name: string;
          email: string;
          platformRole: string;
          status: string;
          mfaEnabled: boolean;
          lastLoginAt: string | null;
        }>;
      }>('/superadmin/admins'),
  });

  const { data: rolesData } = useQuery({
    queryKey: ['superadmin-roles'],
    queryFn: () =>
      api.get<{
        roles: Array<{
          id: string;
          code: string;
          name: string;
          scope: string;
          permissions: string[];
        }>;
      }>('/superadmin/roles'),
  });

  const { data: sessionsData } = useQuery({
    queryKey: ['superadmin-sessions'],
    queryFn: () =>
      api.get<{
        sessions: Array<{
          id: string;
          ipAddress: string | null;
          createdAt: string;
          user: { name: string; email: string; platformRole: string };
        }>;
      }>('/superadmin/sessions'),
  });

  const createAdminMutation = useMutation({
    mutationFn: () => api.post('/superadmin/admins', createForm),
    onSuccess: () => {
      setErrNotice('');
      setCreateForm({ name: '', email: '', password: '' });
      setCreatedNotice('Platform Admin account created.');
      setTimeout(() => setCreatedNotice(''), 4000);
      qc.invalidateQueries({ queryKey: ['superadmin-admins'] });
    },
    onError: (err) => setErrNotice(err instanceof Error ? err.message : 'Admin creation failed'),
  });

  const inviteMutation = useMutation({
    mutationFn: () =>
      api.post<{ devInviteToken?: string }>('/superadmin/admins/invite', { email: inviteEmail }),
    onSuccess: (res) => {
      setErrNotice('');
      setInviteEmail('');
      if (res.devInviteToken) setDevToken(res.devInviteToken);
      qc.invalidateQueries({ queryKey: ['superadmin-admins'] });
    },
    onError: (err) => setErrNotice(err instanceof Error ? err.message : 'Invite failed'),
  });

  const adminStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'ACTIVE' | 'DISABLED' }) =>
      api.patch(`/superadmin/admins/${id}/status`, { status }),
    onSuccess: () => {
      setErrNotice('');
      qc.invalidateQueries({ queryKey: ['superadmin-admins'] });
    },
    onError: (err) => setErrNotice(err instanceof Error ? err.message : 'Status update failed'),
  });

  const revokeSessionMutation = useMutation({
    mutationFn: (id: string) => api.post(`/superadmin/sessions/${id}/revoke`),
    onSuccess: () => {
      setErrNotice('');
      qc.invalidateQueries({ queryKey: ['superadmin-sessions'] });
    },
    onError: (err) => setErrNotice(err instanceof Error ? err.message : 'Revoke failed'),
  });

  if (isLoading) return <LoadingPanel label="Loading admin directory & RBAC..." />;

  return (
    <PageEnter className="space-y-6">
      <div>
        <h1 className="font-display text-xl font-semibold text-[#0D1A33]">
          Admin Management, Sessions & RBAC Matrix
        </h1>
        <p className="mt-0.5 text-sm text-slate-500">
          Provision invite-only platform admins, inspect active sessions, and review least-privilege roles
        </p>
      </div>
      {errNotice && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-semibold text-rose-700">
          {errNotice}
        </div>
      )}
      {createdNotice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-700">
          {createdNotice}
        </div>
      )}

      {/* Create Admin Directly (Super Admin Only) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 className="font-display text-base font-bold text-[#0D1A33]">
          Create Platform Operations Admin (Super Admin Only)
        </h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createAdminMutation.mutate();
          }}
          className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-4"
        >
          <input
            type="text"
            required
            minLength={2}
            value={createForm.name}
            onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
            placeholder="Admin full name"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="email"
            required
            value={createForm.email}
            onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
            placeholder="admin.name@viorabills.in"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="password"
            required
            minLength={8}
            value={createForm.password}
            onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
            placeholder="Strong password (8+ chars)"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={createAdminMutation.isPending}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0D1A33] px-4 py-2 text-sm font-semibold text-white hover:bg-[#16274a] disabled:opacity-50"
          >
            <UserPlus className="h-4 w-4 text-[#FF6A2B]" />
            {createAdminMutation.isPending ? 'Creating...' : 'Create Admin'}
          </button>
        </form>
      </div>

      {/* Invite Admin */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 className="font-display text-base font-bold text-[#0D1A33]">
          Invite Platform Operations Admin
        </h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            inviteMutation.mutate();
          }}
          className="mt-3 flex flex-wrap gap-3"
        >
          <input
            type="email"
            required
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            placeholder="new.admin@viorabills.in"
            className="min-w-64 flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={inviteMutation.isPending}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF6A2B] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            <UserPlus className="h-4 w-4" /> Send Admin Invite
          </button>
        </form>
        {devToken && (
          <div className="mt-3 rounded-xl bg-emerald-50 p-3 text-xs text-emerald-900">
            Dev Invite Link: <code>/accept-invite?token={devToken}</code>
          </div>
        )}
      </div>

      {/* Admins Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="border-b border-slate-100 px-6 py-4">
          <h2 className="font-display text-base font-bold text-[#0D1A33]">
            Platform Administrators
          </h2>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 text-[11px] font-semibold uppercase text-slate-500">
            <tr>
              <th className="px-5 py-3">Name & Email</th>
              <th className="px-5 py-3">Role</th>
              <th className="px-5 py-3">MFA</th>
              <th className="px-5 py-3">Status</th>
              <th className="px-5 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {adminsData?.admins.map((a) => (
              <tr key={a.id}>
                <td className="px-5 py-3.5">
                  <div className="font-bold text-[#0D1A33]">{a.name}</div>
                  <div className="text-[11px] text-slate-500">{a.email}</div>
                </td>
                <td className="px-5 py-3.5 font-semibold">{a.platformRole}</td>
                <td className="px-5 py-3.5">
                  <StatusBadge status={a.mfaEnabled ? 'ACTIVE' : 'PENDING'} label={a.mfaEnabled ? 'Enrolled' : 'Pending Setup'} />
                </td>
                <td className="px-5 py-3.5">
                  <StatusBadge status={a.status} />
                </td>
                <td className="px-5 py-3.5 text-right">
                  {a.platformRole === 'ADMIN' && (
                    <button
                      type="button"
                      disabled={adminStatusMutation.isPending}
                      onClick={() =>
                        adminStatusMutation.mutate({
                          id: a.id,
                          status: a.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE',
                        })
                      }
                      className="rounded-lg border border-slate-200 px-3 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 disabled:opacity-50"
                    >
                      {a.status === 'ACTIVE' ? 'Deactivate' : 'Reactivate'}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* RBAC Matrix + Active Sessions */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="flex items-center gap-2 font-display text-base font-bold text-[#0D1A33]">
            <ShieldCheck className="h-4 w-4 text-[#FF6A2B]" /> RBAC Role & Permission Matrix
          </h2>
          <div className="mt-3 space-y-2.5">
            {rolesData?.roles.map((r) => (
              <div key={r.id} className="rounded-xl border border-slate-200 p-3 text-xs">
                <div className="flex items-center justify-between">
                  <strong className="text-[#0D1A33]">
                    {r.name} ({r.code})
                  </strong>
                  <StatusBadge status="ISSUED" label={r.scope} />
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {r.permissions.map((p) => (
                    <span
                      key={p}
                      className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700"
                    >
                      {p}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="font-display text-base font-bold text-[#0D1A33]">
            Active Platform Sessions ({sessionsData?.sessions.length ?? 0})
          </h2>
          <div className="mt-3 max-h-96 divide-y divide-slate-100 overflow-y-auto text-xs">
            {sessionsData?.sessions.map((s) => (
              <div key={s.id} className="flex items-center justify-between py-2.5">
                <div>
                  <div className="font-bold text-[#0D1A33]">
                    {s.user.name} ({s.user.platformRole})
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {s.user.email} • IP: {s.ipAddress}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={revokeSessionMutation.isPending}
                  onClick={() => revokeSessionMutation.mutate(s.id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1 text-[11px] font-semibold text-rose-600 disabled:opacity-50"
                >
                  <Trash2 className="h-3 w-3" /> Revoke
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </PageEnter>
  );
}
