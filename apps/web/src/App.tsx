import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { LoadingPanel } from './components/ui';
import { PortalLayout } from './components/PortalLayout';

// Route-level code splitting so Auth, User, Admin, and Super Admin chunks load on demand
const LoginPage = lazy(() => import('./pages/AuthPages').then((m) => ({ default: m.LoginPage })));
const RegisterPage = lazy(() =>
  import('./pages/AuthPages').then((m) => ({ default: m.RegisterPage })),
);
const VerifyEmailPage = lazy(() =>
  import('./pages/AuthPages').then((m) => ({ default: m.VerifyEmailPage })),
);
const ForgotPasswordPage = lazy(() =>
  import('./pages/AuthPages').then((m) => ({ default: m.ForgotPasswordPage })),
);
const ResetPasswordPage = lazy(() =>
  import('./pages/AuthPages').then((m) => ({ default: m.ResetPasswordPage })),
);
const AcceptInvitePage = lazy(() =>
  import('./pages/AuthPages').then((m) => ({ default: m.AcceptInvitePage })),
);
const MfaGatePage = lazy(() =>
  import('./pages/AuthPages').then((m) => ({ default: m.MfaGatePage })),
);
const OnboardingPage = lazy(() =>
  import('./pages/AuthPages').then((m) => ({ default: m.OnboardingPage })),
);

const DashboardPage = lazy(() =>
  import('./pages/user/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);
const CustomersPage = lazy(() =>
  import('./pages/user/CustomersPage').then((m) => ({ default: m.CustomersPage })),
);
const ProductsPage = lazy(() =>
  import('./pages/user/ProductsPage').then((m) => ({ default: m.ProductsPage })),
);
const InvoicesPage = lazy(() =>
  import('./pages/user/InvoicesPage').then((m) => ({ default: m.InvoicesPage })),
);
const InvoiceBuilderPage = lazy(() =>
  import('./pages/user/InvoiceBuilderPage').then((m) => ({ default: m.InvoiceBuilderPage })),
);
const InvoiceDetailPage = lazy(() =>
  import('./pages/user/InvoiceDetailPage').then((m) => ({ default: m.InvoiceDetailPage })),
);
const PaymentsPage = lazy(() =>
  import('./pages/user/PaymentsPage').then((m) => ({ default: m.PaymentsPage })),
);
const ReportsPage = lazy(() =>
  import('./pages/user/ReportsPage').then((m) => ({ default: m.ReportsPage })),
);
const ExpensesPage = lazy(() =>
  import('./pages/user/ExpensesPage').then((m) => ({ default: m.ExpensesPage })),
);
const SupportPage = lazy(() =>
  import('./pages/user/SupportPage').then((m) => ({ default: m.SupportPage })),
);
const SettingsPage = lazy(() =>
  import('./pages/user/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);

const AdminDashboardPage = lazy(() =>
  import('./pages/admin/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage })),
);
const AdminBusinessesPage = lazy(() =>
  import('./pages/admin/AdminBusinessesPage').then((m) => ({ default: m.AdminBusinessesPage })),
);
const AdminTicketsPage = lazy(() =>
  import('./pages/admin/AdminTicketsPage').then((m) => ({ default: m.AdminTicketsPage })),
);
const AdminSubscriptionsPage = lazy(() =>
  import('./pages/admin/AdminSubscriptionsPage').then((m) => ({
    default: m.AdminSubscriptionsPage,
  })),
);

const SuperAdminDashboardPage = lazy(() =>
  import('./pages/superadmin/SuperAdminDashboardPage').then((m) => ({
    default: m.SuperAdminDashboardPage,
  })),
);
const SuperAdminApprovalsPage = lazy(() =>
  import('./pages/superadmin/SuperAdminApprovalsPage').then((m) => ({
    default: m.SuperAdminApprovalsPage,
  })),
);
const SuperAdminAccessPage = lazy(() =>
  import('./pages/superadmin/SuperAdminAccessPage').then((m) => ({
    default: m.SuperAdminAccessPage,
  })),
);
const SuperAdminConfigPage = lazy(() =>
  import('./pages/superadmin/SuperAdminConfigPage').then((m) => ({
    default: m.SuperAdminConfigPage,
  })),
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      staleTime: 30_000,
      retry: 1,
    },
  },
});

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || 'Unexpected rendering error' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F4F7FB] p-6">
          <div className="max-w-md rounded-xl border border-rose-200 bg-white p-8 text-center shadow-sm">
            <h2 className="font-display text-lg font-semibold text-[#0D1A33]">
              Something went wrong
            </h2>
            <p className="mt-2 text-xs text-slate-600">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 rounded-lg bg-[#0D1A33] px-4 py-2 text-xs font-semibold text-white hover:bg-[#16274a]"
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function SmartHomeRedirect() {
  const { auth, isLoading } = useAuth();
  if (isLoading) return <LoadingPanel label="Restoring Viora Bills session..." />;
  if (!auth?.authenticated) return <Navigate to="/login" replace />;
  if (auth.mfaRequired) return <Navigate to="/mfa" replace />;
  if (auth.user?.platformRole === 'SUPER_ADMIN') return <Navigate to="/super-admin" replace />;
  if (auth.user?.platformRole === 'ADMIN') return <Navigate to="/admin" replace />;
  if (!auth.activeBusiness) return <Navigate to="/onboarding" replace />;
  return <Navigate to="/app" replace />;
}

function ProtectedUserPortal({ children }: { children: React.ReactNode }) {
  const { auth, isLoading, logout, switchBusiness } = useAuth();
  if (isLoading) return <LoadingPanel label="Loading workspace..." />;
  if (!auth?.authenticated) return <Navigate to="/login" replace />;
  if (auth.mfaRequired) return <Navigate to="/mfa" replace />;
  if (!auth.activeBusiness) return <Navigate to="/onboarding" replace />;
  if (auth.activeBusiness.status === 'SUSPENDED' || auth.activeBusiness.status === 'CLOSED') {
    const isClosed = auth.activeBusiness.status === 'CLOSED';
    const otherActive = auth.businesses?.filter((b) => b.status === 'ACTIVE') ?? [];
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F7FB] p-6">
        <div className="w-full max-w-md rounded-xl border border-rose-200 bg-white p-8 text-center shadow-sm">
          <h2 className="font-display text-xl font-semibold text-rose-700">
            {isClosed ? 'Workspace Closed' : 'Workspace Suspended'}
          </h2>
          <p className="mt-2 text-xs leading-relaxed text-slate-600">
            {isClosed
              ? 'This business workspace has been permanently closed. Contact Viora Support for historical export assistance.'
              : 'This business workspace is currently suspended. Please contact Viora Tech Support for reactivation review.'}
          </p>
          {otherActive.length > 0 && (
            <div className="mt-5 space-y-2 border-t border-slate-100 pt-4 text-left">
              <div className="text-xs font-medium text-slate-500">Switch to an active workspace:</div>
              {otherActive.map((b) => (
                <button
                  key={b.businessId}
                  type="button"
                  onClick={() => void switchBusiness(b.businessId)}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs font-semibold text-[#0D1A33] hover:bg-slate-100"
                >
                  {b.businessName}
                </button>
              ))}
            </div>
          )}
          <div className="mt-5 flex justify-center gap-3">
            <button
              type="button"
              onClick={() => void logout()}
              className="rounded-lg bg-[#0D1A33] px-4 py-2 text-xs font-semibold text-white hover:bg-[#16274a]"
            >
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }
  return (
    <PortalLayout portal="USER">
      <Suspense fallback={<LoadingPanel label="Loading page..." />}>{children}</Suspense>
    </PortalLayout>
  );
}

function ProtectedAdminPortal({ children }: { children: React.ReactNode }) {
  const { auth, isLoading } = useAuth();
  if (isLoading) return <LoadingPanel label="Verifying Admin access..." />;
  if (!auth?.authenticated) return <Navigate to="/login" replace />;
  if (auth.user?.platformRole !== 'ADMIN' && auth.user?.platformRole !== 'SUPER_ADMIN') {
    return <Navigate to="/app" replace />;
  }
  if (auth.mfaRequired) return <Navigate to="/mfa" replace />;
  return (
    <PortalLayout portal="ADMIN">
      <Suspense fallback={<LoadingPanel label="Loading admin module..." />}>{children}</Suspense>
    </PortalLayout>
  );
}

function ProtectedSuperAdminPortal({ children }: { children: React.ReactNode }) {
  const { auth, isLoading } = useAuth();
  if (isLoading) return <LoadingPanel label="Verifying Super Admin governance..." />;
  if (!auth?.authenticated) return <Navigate to="/login" replace />;
  if (auth.user?.platformRole !== 'SUPER_ADMIN') {
    return <Navigate to="/" replace />;
  }
  if (auth.mfaRequired) return <Navigate to="/mfa" replace />;
  return (
    <PortalLayout portal="SUPER_ADMIN">
      <Suspense fallback={<LoadingPanel label="Loading governance module..." />}>
        {children}
      </Suspense>
    </PortalLayout>
  );
}

export function App() {
  return (
    <AppErrorBoundary>
      <ThemeProvider>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <MotionConfig reducedMotion="user">
              <BrowserRouter>
                <Suspense fallback={<LoadingPanel label="Loading Viora Bills..." />}>
            <Routes>
              <Route path="/" element={<SmartHomeRedirect />} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/verify-email" element={<VerifyEmailPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/accept-invite" element={<AcceptInvitePage />} />
              <Route path="/mfa" element={<MfaGatePage />} />
              <Route path="/onboarding" element={<OnboardingPage />} />

              {/* Portal 1: Business User Portal */}
              <Route
                path="/app"
                element={
                  <ProtectedUserPortal>
                    <DashboardPage />
                  </ProtectedUserPortal>
                }
              />
              <Route
                path="/app/customers"
                element={
                  <ProtectedUserPortal>
                    <CustomersPage />
                  </ProtectedUserPortal>
                }
              />
              <Route
                path="/app/products"
                element={
                  <ProtectedUserPortal>
                    <ProductsPage />
                  </ProtectedUserPortal>
                }
              />
              <Route
                path="/app/invoices"
                element={
                  <ProtectedUserPortal>
                    <InvoicesPage />
                  </ProtectedUserPortal>
                }
              />
              <Route
                path="/app/invoices/new"
                element={
                  <ProtectedUserPortal>
                    <InvoiceBuilderPage />
                  </ProtectedUserPortal>
                }
              />
              <Route
                path="/app/invoices/:id/edit"
                element={
                  <ProtectedUserPortal>
                    <InvoiceBuilderPage />
                  </ProtectedUserPortal>
                }
              />
              <Route
                path="/app/invoices/:id"
                element={
                  <ProtectedUserPortal>
                    <InvoiceDetailPage />
                  </ProtectedUserPortal>
                }
              />
              <Route
                path="/app/payments"
                element={
                  <ProtectedUserPortal>
                    <PaymentsPage />
                  </ProtectedUserPortal>
                }
              />
              <Route
                path="/app/reports"
                element={
                  <ProtectedUserPortal>
                    <ReportsPage />
                  </ProtectedUserPortal>
                }
              />
              <Route
                path="/app/expenses"
                element={
                  <ProtectedUserPortal>
                    <ExpensesPage />
                  </ProtectedUserPortal>
                }
              />
              <Route
                path="/app/support"
                element={
                  <ProtectedUserPortal>
                    <SupportPage />
                  </ProtectedUserPortal>
                }
              />
              <Route
                path="/app/settings"
                element={
                  <ProtectedUserPortal>
                    <SettingsPage />
                  </ProtectedUserPortal>
                }
              />
              <Route
                path="/app/subscription"
                element={
                  <ProtectedUserPortal>
                    <SettingsPage forcedTab="subscription" />
                  </ProtectedUserPortal>
                }
              />

              {/* Portal 2: Admin Operations Portal */}
              <Route
                path="/admin"
                element={
                  <ProtectedAdminPortal>
                    <AdminDashboardPage />
                  </ProtectedAdminPortal>
                }
              />
              <Route
                path="/admin/businesses"
                element={
                  <ProtectedAdminPortal>
                    <AdminBusinessesPage />
                  </ProtectedAdminPortal>
                }
              />
              <Route
                path="/admin/subscriptions"
                element={
                  <ProtectedAdminPortal>
                    <AdminSubscriptionsPage />
                  </ProtectedAdminPortal>
                }
              />
              <Route
                path="/admin/tickets"
                element={
                  <ProtectedAdminPortal>
                    <AdminTicketsPage />
                  </ProtectedAdminPortal>
                }
              />
              <Route path="/admin/monitoring" element={<Navigate to="/admin" replace />} />

              {/* Portal 3: Super Admin Governance Portal */}
              <Route
                path="/super-admin"
                element={
                  <ProtectedSuperAdminPortal>
                    <SuperAdminDashboardPage />
                  </ProtectedSuperAdminPortal>
                }
              />
              <Route
                path="/super-admin/approvals"
                element={
                  <ProtectedSuperAdminPortal>
                    <SuperAdminApprovalsPage />
                  </ProtectedSuperAdminPortal>
                }
              />
              <Route
                path="/super-admin/access"
                element={
                  <ProtectedSuperAdminPortal>
                    <SuperAdminAccessPage />
                  </ProtectedSuperAdminPortal>
                }
              />
              <Route
                path="/super-admin/config"
                element={
                  <ProtectedSuperAdminPortal>
                    <SuperAdminConfigPage />
                  </ProtectedSuperAdminPortal>
                }
              />

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
        </MotionConfig>
      </AuthProvider>
    </QueryClientProvider>
      </ThemeProvider>
    </AppErrorBoundary>
  );
}
