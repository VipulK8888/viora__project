import React, { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  Building2,
  CreditCard,
  Crown,
  FileBarChart2,
  FileText,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Plus,
  Receipt,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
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
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);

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
    { to: '/app/subscription', label: 'Purchase Subscription', icon: <Crown className="h-4 w-4" /> },
  ];

  const adminNav: NavItem[] = [
    { to: '/admin', label: 'Operations Dashboard', icon: <LayoutDashboard className="h-4 w-4" />, end: true },
    { to: '/admin/businesses', label: 'Business Directory', icon: <Building2 className="h-4 w-4" /> },
    { to: '/admin/subscriptions', label: 'Subscription Payments', icon: <CreditCard className="h-4 w-4" /> },
    { to: '/admin/tickets', label: 'Support Queue', icon: <HelpCircle className="h-4 w-4" /> },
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

      {portal === 'USER' && auth?.businesses && auth.businesses.length > 1 && (
        <div className="border-b border-white/10 px-4 py-2.5">
          <select
            id="portal-active-business"
            data-sidebar-control="true"
            value={auth.activeBusiness?.id ?? ''}
            onChange={(e) => switchBusiness(e.target.value)}
            className="w-full rounded-md border border-white/15 bg-[#16274A] px-2 py-1.5 text-xs font-medium text-white focus:border-[#FF6A2B] focus:outline-none"
          >
            {auth.businesses.map((b) => (
              <option key={b.businessId} value={b.businessId}>
                {b.businessName}
              </option>
            ))}
          </select>
        </div>
      )}

      {portal === 'USER' && (
        <div className="px-4 pt-3 pb-1">
          <Link
            to="/app/invoices/new"
            onClick={() => setSidebarOpen(false)}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#FF6A2B] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#e5581c]"
          >
            <Plus className="h-4 w-4" />
            New invoice
          </Link>
        </div>
      )}

      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-3">
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={() => setSidebarOpen(false)}
            className={({ isActive }) =>
              `flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                isActive
                  ? 'bg-white/10 text-white font-semibold'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <span className={isActive ? 'text-[#FF6A2B]' : 'text-slate-400'}>
                  {item.icon}
                </span>
                <span>{item.label}</span>
              </>
            )}
          </NavLink>
        ))}

        {auth?.user?.platformRole === 'SUPER_ADMIN' && (
          <div className="mt-4 border-t border-white/10 pt-3">
            <div className="px-3 pb-1.5 text-xs font-medium text-slate-400">
              Switch portal
            </div>
            <Link
              to="/super-admin"
              className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/5 hover:text-white"
            >
              <ShieldAlert className="h-3.5 w-3.5 text-[#FF6A2B]" /> Super Admin Governance
            </Link>
            <Link
              to="/admin"
              className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/5 hover:text-white"
            >
              <Activity className="h-3.5 w-3.5 text-slate-400" /> Operations Admin View
            </Link>
          </div>
        )}
      </nav>

      <div className="border-t border-white/10 p-4 space-y-3">
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          className="flex w-full items-center justify-between rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/10 hover:text-white"
        >
          <span className="flex items-center gap-2">
            {theme === 'dark' ? (
              <Sun className="h-3.5 w-3.5 text-amber-300" />
            ) : (
              <Moon className="h-3.5 w-3.5 text-[#8FB4E3]" />
            )}
            <span>{theme === 'dark' ? 'White Theme' : 'Dark Theme'}</span>
          </span>
          <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-200">
            {theme === 'dark' ? 'Dark' : 'White'}
          </span>
        </button>

        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-white">{auth?.user?.name}</div>
            <div className="truncate text-[11px] text-slate-400">{auth?.user?.email}</div>
          </div>
          <div className="flex items-center gap-1">
            {portal === 'USER' && (
              <Link
                to="/app/settings"
                onClick={() => setSidebarOpen(false)}
                title="Business Settings"
                aria-label="Business Settings"
                className="rounded-lg p-2 text-slate-400 transition hover:bg-white/10 hover:text-white"
              >
                <Settings className="h-4 w-4" />
              </Link>
            )}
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
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#F4F7FB] lg:h-screen lg:overflow-hidden print:h-auto print:overflow-visible">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden h-full w-64 shrink-0 overflow-hidden lg:block">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer with Motion springs */}
      <AnimatePresence>
        {sidebarOpen && (
          <div className="no-print fixed inset-0 z-50 flex lg:hidden">
            <motion.button
              type="button"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              aria-label="Close navigation menu"
              className="fixed inset-0 border-0 bg-slate-900/60 p-0 backdrop-blur-xs"
              onClick={() => setSidebarOpen(false)}
            />
            <motion.aside
              initial={{ x: -290 }}
              animate={{ x: 0 }}
              exit={{ x: -290 }}
              transition={{ type: 'spring', bounce: 0.1, duration: 0.28 }}
              className="relative z-10 w-72 max-w-[85vw] shadow-2xl"
            >
              {renderSidebarContent()}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col lg:h-full lg:overflow-hidden print:h-auto print:overflow-visible">
        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white px-4 sm:px-6 lg:hidden">
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
            aria-label="Open menu"
          >
            <Menu className="h-4 w-4" />
          </button>
          <BrandLogo subtitle="Billing Suite" />
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4 text-amber-400" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
          </button>
        </header>

        <div className="flex-1 lg:overflow-y-auto print:overflow-visible">
          <motion.main
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, ease: 'easeOut' }}
            className="mx-auto w-full max-w-[1440px] p-4 sm:p-6 lg:p-8"
          >
            {children}
          </motion.main>
        </div>
      </div>
    </div>
  );
}
