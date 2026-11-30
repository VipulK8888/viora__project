import React, { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  Bell,
  Building2,
  CheckCheck,
  CreditCard,
  FileBarChart2,
  FileText,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Plus,
  Receipt,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { BrandLogo } from './BrandLogo';

interface NavItem {
  to: string;
  label: string;
  icon: React.ReactNode;
  end?: boolean;
}

export function PortalLayout({
  portal,
  children,
}: {
  portal: 'USER' | 'ADMIN' | 'SUPER_ADMIN';
  children: React.ReactNode;
}) {
  const { auth, logout, switchBusiness } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const { data: notifData } = useQuery({
    queryKey: ['notifications'],
    queryFn: () =>
      api.get<{
        notifications: Array<{
          id: string;
          title: string;
          message: string;
          readAt: string | null;
          createdAt: string;
          linkUrl: string | null;
        }>;
      }>('/business/notifications'),
    enabled: Boolean(auth?.authenticated),
    staleTime: 60_000,
  });

  const { data: annData } = useQuery({
    queryKey: ['announcements'],
    queryFn: () =>
      api.get<{
        announcements: Array<{
          id: string;
          title: string;
          body: string;
          severity: 'INFO' | 'MAINTENANCE' | 'WARNING';
        }>;
      }>('/business/announcements'),
    enabled: Boolean(auth?.authenticated),
    staleTime: 300_000,
  });

  const markAllRead = useMutation({
    mutationFn: () => api.post('/business/notifications/read-all'),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
    },
  });

  const expensesEnabled = auth?.featureFlags?.enableExpenses !== false;

  const userNav: NavItem[] = [
    { to: '/app', label: 'Dashboard', icon: <LayoutDashboard className="h-4 w-4" />, end: true },
    { to: '/app/invoices', label: 'Invoices', icon: <FileText className="h-4 w-4" /> },
    { to: '/app/customers', label: 'Customers', icon: <Users className="h-4 w-4" /> },
    { to: '/app/products', label: 'Products & Services', icon: <Package className="h-4 w-4" /> },
    { to: '/app/payments', label: 'Payments', icon: <CreditCard className="h-4 w-4" /> },
    { to: '/app/reports', label: 'Sales & GST Reports', icon: <FileBarChart2 className="h-4 w-4" /> },
    ...(expensesEnabled
      ? [{ to: '/app/expenses', label: 'Expenses', icon: <Receipt className="h-4 w-4" /> }]
      : []),
    { to: '/app/support', label: 'Support', icon: <HelpCircle className="h-4 w-4" /> },
    { to: '/app/settings', label: 'Business Settings', icon: <Settings className="h-4 w-4" /> },
  ];

  const adminNav: NavItem[] = [
    { to: '/admin', label: 'Operations Dashboard', icon: <LayoutDashboard className="h-4 w-4" />, end: true },
    { to: '/admin/businesses', label: 'Business Directory', icon: <Building2 className="h-4 w-4" /> },
    { to: '/admin/tickets', label: 'Support Queue', icon: <HelpCircle className="h-4 w-4" /> },
    { to: '/admin/monitoring', label: 'Monitoring & Notices', icon: <Activity className="h-4 w-4" /> },
  ];

  const superAdminNav: NavItem[] = [
    { to: '/super-admin', label: 'Global Dashboard', icon: <LayoutDashboard className="h-4 w-4" />, end: true },
    { to: '/super-admin/approvals', label: 'Approvals & Privacy', icon: <ShieldAlert className="h-4 w-4" /> },
    { to: '/super-admin/access', label: 'Admins & RBAC Matrix', icon: <ShieldCheck className="h-4 w-4" /> },
    { to: '/super-admin/config', label: 'Platform Config & Audit', icon: <Sliders className="h-4 w-4" /> },
  ];

  const navItems =
    portal === 'SUPER_ADMIN' ? superAdminNav : portal === 'ADMIN' ? adminNav : userNav;

  const portalLabel =
    portal === 'SUPER_ADMIN'
      ? 'Governance Portal'
      : portal === 'ADMIN'
        ? 'Operations Portal'
        : 'Business Workspace';

  const notifications = notifData?.notifications ?? [];
  const unreadCount = notifications.filter((n) => !n.readAt).length;
  const activeAnnouncement = annData?.announcements?.[0];

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col bg-[#0D1A33] text-white">
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
        <BrandLogo dark subtitle={portalLabel} />
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white lg:hidden"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {portal === 'USER' && auth?.businesses && auth.businesses.length > 0 && (
        <div className="border-b border-white/10 px-4 py-3">
          {auth.businesses.length > 1 ? (
            <>
              <label
                htmlFor="portal-active-business"
                className="block text-[10px] font-semibold uppercase tracking-wider text-[#8FB4E3]"
              >
                Active Business
              </label>
              <select
                id="portal-active-business"
                value={auth.activeBusiness?.id ?? ''}
                onChange={(e) => switchBusiness(e.target.value)}
                className="mt-1 w-full rounded-lg border border-white/15 bg-[#16274A] px-2.5 py-1.5 text-xs font-semibold text-white focus:border-[#FF6A2B] focus:outline-none"
              >
                {auth.businesses.map((b) => (
                  <option key={b.businessId} value={b.businessId}>
                    {b.businessName} ({b.roleCode})
                  </option>
                ))}
              </select>
            </>
          ) : (
            <>
              <div className="block text-[10px] font-semibold uppercase tracking-wider text-[#8FB4E3]">
                Active Business
              </div>
              <div className="mt-1 truncate text-xs font-semibold text-white">
                {auth.activeBusiness?.name}
              </div>
            </>
          )}
          <div className="mt-1 text-[11px] text-slate-400">
            Role: <span className="text-[#8FB4E3]">{auth.activeBusiness?.roleCode}</span>
          </div>
        </div>
      )}

      {portal === 'USER' && (
        <div className="px-4 pt-4">
          <Link
            to="/app/invoices/new"
            onClick={() => setSidebarOpen(false)}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#FF6A2B] px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-[#FF6A2B]/25 transition hover:bg-[#e5581c]"
          >
            <Plus className="h-4 w-4" />
            New Invoice
          </Link>
        </div>
      )}

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={() => setSidebarOpen(false)}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                isActive
                  ? 'bg-white/12 text-white shadow-xs ring-1 ring-[#8FB4E3]/30'
                  : 'text-slate-300 hover:bg-white/6 hover:text-white'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <span className={isActive ? 'text-[#FF6A2B]' : 'text-[#8FB4E3]'}>
                  {item.icon}
                </span>
                <span>{item.label}</span>
              </>
            )}
          </NavLink>
        ))}

        {auth?.user?.platformRole === 'SUPER_ADMIN' && (
          <div className="mt-6 border-t border-white/10 pt-4">
            <div className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-wider text-[#8FB4E3]">
              Switch Portal
            </div>
            <Link
              to="/super-admin"
              className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/6 hover:text-white"
            >
              <ShieldAlert className="h-3.5 w-3.5 text-[#FF6A2B]" /> Super Admin Governance
            </Link>
            <Link
              to="/admin"
              className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-slate-300 hover:bg-white/6 hover:text-white"
            >
              <Activity className="h-3.5 w-3.5 text-[#8FB4E3]" /> Operations Admin View
            </Link>
          </div>
        )}
      </nav>

      <div className="border-t border-white/10 p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-white">{auth?.user?.name}</div>
            <div className="truncate text-[11px] text-slate-400">{auth?.user?.email}</div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            title="Sign out"
            className="rounded-lg p-2 text-slate-400 transition hover:bg-white/10 hover:text-white"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F4F7FB]">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden w-64 shrink-0 lg:block">{renderSidebarContent()}</aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Close navigation menu"
            className="fixed inset-0 border-0 bg-slate-900/50 p-0 backdrop-blur-xs"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw]">{renderSidebarContent()}</aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur-sm sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 lg:hidden"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="hidden items-center gap-2 sm:flex">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0D1A33]/6 px-3 py-1 text-xs font-semibold text-[#0D1A33]">
                <span className="h-2 w-2 rounded-full bg-[#FF6A2B]" />
                {portalLabel}
              </span>
              {portal === 'USER' && auth?.activeBusiness?.settings && (
                <span className="rounded-full bg-[#8FB4E3]/20 px-2.5 py-1 text-[11px] font-semibold text-[#0D1A33]">
                  {auth.activeBusiness.settings.gstEnabled ? 'GST Enabled' : 'Non-GST Mode'} •{' '}
                  {auth.activeBusiness.settings.state}
                </span>
              )}
              {portal === 'ADMIN' && (
                <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-800 ring-1 ring-amber-200">
                  Tenant Financial Data Isolated
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                className="relative rounded-xl border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-50"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#FF6A2B] px-1 text-[10px] font-bold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-2xl border border-slate-200 bg-white p-3 shadow-xl">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                    <span className="text-xs font-bold text-[#0D1A33]">Notifications</span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={() => markAllRead.mutate()}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#FF6A2B] hover:underline"
                      >
                        <CheckCheck className="h-3.5 w-3.5" /> Mark all read
                      </button>
                    )}
                  </div>
                  <div className="mt-2 max-h-64 space-y-2 overflow-y-auto">
                    {notifications.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-400">
                        You are all caught up.
                      </p>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          className={`rounded-xl p-2.5 text-xs ${
                            n.readAt ? 'bg-slate-50 text-slate-600' : 'bg-[#8FB4E3]/15 text-[#0D1A33]'
                          }`}
                        >
                          <div className="font-semibold">{n.title}</div>
                          <div className="mt-0.5 text-[11px] opacity-85">{n.message}</div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {portal === 'USER' && (
              <Link
                to="/app/invoices/new"
                className="hidden items-center gap-1.5 rounded-xl bg-[#0D1A33] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[#16274a] sm:inline-flex"
              >
                <Plus className="h-3.5 w-3.5 text-[#FF6A2B]" /> Create Invoice
              </Link>
            )}
          </div>
        </header>

        {activeAnnouncement && (
          <div
            className={`no-print flex items-center gap-2 border-b px-4 py-2 text-xs sm:px-6 ${
              activeAnnouncement.severity === 'WARNING'
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : activeAnnouncement.severity === 'MAINTENANCE'
                  ? 'border-orange-200 bg-orange-50 text-orange-900'
                  : 'border-[#8FB4E3]/40 bg-[#8FB4E3]/15 text-[#0D1A33]'
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#FF6A2B]" />
            <span className="font-bold">{activeAnnouncement.title}:</span>
            <span className="truncate">{activeAnnouncement.body}</span>
          </div>
        )}

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}
