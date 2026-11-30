export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Viora Bills API',
    version: '1.0.0',
    description:
      'Multi-tenant GST & Business Billing REST API covering User Portal, Admin Operations Portal, and Super Admin Governance Portal.',
  },
  servers: [{ url: '/api/v1' }],
  paths: {
    '/health': { get: { summary: 'Health check', responses: { '200': { description: 'OK' } } } },
    '/auth/register': { post: { summary: 'Register user account', responses: { '201': { description: 'Created' } } } },
    '/auth/login': { post: { summary: 'Sign in with HttpOnly session cookie + CSRF token', responses: { '200': { description: 'Authenticated' } } } },
    '/auth/me': { get: { summary: 'Current session, active business, feature flags', responses: { '200': { description: 'Session profile' } } } },
    '/business/onboarding': { post: { summary: 'Create business workspace', responses: { '201': { description: 'Created' } } } },
    '/business/settings': {
      get: { summary: 'Get business profile & GST/invoice settings', responses: { '200': { description: 'Settings' } } },
      put: { summary: 'Update business profile & settings', responses: { '200': { description: 'Updated' } } },
    },
    '/customers': {
      get: { summary: 'Search and paginate tenant customers', responses: { '200': { description: 'List' } } },
      post: { summary: 'Create customer', responses: { '201': { description: 'Created' } } },
    },
    '/products': {
      get: { summary: 'Search and paginate products/services', responses: { '200': { description: 'List' } } },
      post: { summary: 'Create product/service', responses: { '201': { description: 'Created' } } },
    },
    '/invoices': {
      get: { summary: 'List/search/filter invoices', responses: { '200': { description: 'List' } } },
      post: { summary: 'Create invoice draft (server calculated)', responses: { '201': { description: 'Created' } } },
    },
    '/invoices/{id}/issue': { post: { summary: 'Atomically issue draft invoice with unique FY series number', responses: { '200': { description: 'Issued' } } } },
    '/invoices/{id}/credit-note': { post: { summary: 'Issue credit note against issued invoice', responses: { '201': { description: 'Credited' } } } },
    '/invoices/{id}/pdf': { get: { summary: 'Stream invoice PDF document', responses: { '200': { description: 'application/pdf' } } } },
    '/payments': {
      get: { summary: 'List payments ledger', responses: { '200': { description: 'List' } } },
      post: { summary: 'Record payment & generate receipt atomically', responses: { '201': { description: 'Recorded' } } },
    },
    '/payments/{id}/reverse': { post: { summary: 'Reverse payment with mandatory audit reason', responses: { '201': { description: 'Reversed' } } } },
    '/reports/dashboard': { get: { summary: 'Dashboard KPIs, trends & overdue list', responses: { '200': { description: 'Summary' } } } },
    '/reports/sales': { get: { summary: 'Daily/monthly sales, GST HSN & customer dues report', responses: { '200': { description: 'Report' } } } },
    '/tickets': {
      get: { summary: 'List business support tickets', responses: { '200': { description: 'List' } } },
      post: { summary: 'Create support ticket', responses: { '201': { description: 'Created' } } },
    },
    '/admin/dashboard': { get: { summary: 'Admin operations KPIs (MFA required)', responses: { '200': { description: 'Operations KPIs' } } } },
    '/superadmin/dashboard': { get: { summary: 'Super Admin global governance KPIs (MFA required)', responses: { '200': { description: 'Governance KPIs' } } } },
  },
};
