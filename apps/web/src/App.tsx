import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LoadingPanel } from './components/ui';
import { PortalLayout } from './components/PortalLayout';
import {
  AcceptInvitePage,
  ForgotPasswordPage,
  LoginPage,
  MfaGatePage,
  OnboardingPage,
  RegisterPage,
  ResetPasswordPage,
  VerifyEmailPage,
} from './pages/AuthPages';
import { DashboardPage } from './pages/user/DashboardPage';
import { CustomersPage } from './pages/user/CustomersPage';
import { ProductsPage } from './pages/user/ProductsPage';
import { InvoicesPage } from './pages/user/InvoicesPage';
import { InvoiceBuilderPage } from './pages/user/InvoiceBuilderPage';
import { InvoiceDetailPage } from './pages/user/InvoiceDetailPage';
import { PaymentsPage } from './pages/user/PaymentsPage';
import { ReportsPage } from './pages/user/ReportsPage';
import { ExpensesPage } from './pages/user/ExpensesPage';
import { SupportPage } from './pages/user/SupportPage';
import { SettingsPage } from './pages/user/SettingsPage';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { AdminBusinessesPage } from './pages/admin/AdminBusinessesPage';
import { AdminTicketsPage } from './pages/admin/AdminTicketsPage';
import { AdminMonitoringPage } from './pages/admin/AdminMonitoringPage';
import { SuperAdminDashboardPage } from './pages/superadmin/SuperAdminDashboardPage';
import { SuperAdminApprovalsPage } from './pages/superadmin/SuperAdminApprovalsPage';
import { SuperAdminAccessPage } from './pages/superadmin/SuperAdminAccessPage';
import { SuperAdminConfigPage } from './pages/superadmin/SuperAdminConfigPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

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
  const { auth, isLoading } = useAuth();
  if (isLoading) return <LoadingPanel label="Loading workspace..." />;
  if (!auth?.authenticated) return <Navigate to="/login" replace />;
  if (auth.mfaRequired) return <Navigate to="/mfa" replace />;
  if (!auth.activeBusiness) return <Navigate to="/onboarding" replace />;
  if (auth.activeBusiness.status === 'SUSPENDED') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F4F7FB] p-6">
        <div className="max-w-md rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-sm">
          <h2 className="font-display text-xl font-bold text-rose-700">Workspace Suspended</h2>
          <p className="mt-2 text-sm text-slate-600">
            This business workspace is currently suspended. Please contact Viora Tech Support for reactivation review.
          </p>
        </div>
      </div>
    );
  }
  return <PortalLayout portal="USER">{children}</PortalLayout>;
}

function ProtectedAdminPortal({ children }: { children: React.ReactNode }) {
  const { auth, isLoading } = useAuth();
  if (isLoading) return <LoadingPanel label="Verifying Admin access..." />;
  if (!auth?.authenticated) return <Navigate to="/login" replace />;
  if (auth.user?.platformRole !== 'ADMIN' && auth.user?.platformRole !== 'SUPER_ADMIN') {
    return <Navigate to="/app" replace />;
  }
  if (auth.mfaRequired) return <Navigate to="/mfa" replace />;
  return <PortalLayout portal="ADMIN">{children}</PortalLayout>;
}

function ProtectedSuperAdminPortal({ children }: { children: React.ReactNode }) {
  const { auth, isLoading } = useAuth();
  if (isLoading) return <LoadingPanel label="Verifying Super Admin governance..." />;
  if (!auth?.authenticated) return <Navigate to="/login" replace />;
  if (auth.user?.platformRole !== 'SUPER_ADMIN') {
    return <Navigate to="/" replace />;
  }
  if (auth.mfaRequired) return <Navigate to="/mfa" replace />;
  return <PortalLayout portal="SUPER_ADMIN">{children}</PortalLayout>;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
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
              path="/admin/tickets"
              element={
                <ProtectedAdminPortal>
                  <AdminTicketsPage />
                </ProtectedAdminPortal>
              }
            />
            <Route
              path="/admin/monitoring"
              element={
                <ProtectedAdminPortal>
                  <AdminMonitoringPage />
                </ProtectedAdminPortal>
              }
            />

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
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}
