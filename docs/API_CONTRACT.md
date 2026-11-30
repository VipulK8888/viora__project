# Viora Bills REST API Contract (`/api/v1`)

Interactive OpenAPI / Swagger UI is served in non-production environments at **`GET /api/v1/docs`** (JSON spec at **`GET /api/v1/openapi.json`**).

## Authentication & Security Headers

- **Cookie:** `viora_session` (`HttpOnly`, `SameSite=Lax`, `Secure` in production)
- **CSRF Protection:** All `POST`, `PUT`, `PATCH`, and `DELETE` requests on authenticated routes require `X-CSRF-Token` matching the session's `csrfToken` returned by `/auth/login` and `/auth/me`.
- **Idempotency:** Invoice issuance (`POST /invoices/:id/issue`), credit notes (`POST /invoices/:id/credit-note`), payments (`POST /payments`), and reversals (`POST /payments/:id/reverse`) honor `Idempotency-Key` header or `idempotencyKey` body field.

## Endpoint Summary

### Authentication & Sessions
- `GET /api/v1/auth/public-config` — Public feature config
- `POST /api/v1/auth/register` — Register user & enqueue email verification
- `POST /api/v1/auth/verify-email` — Verify email token
- `POST /api/v1/auth/login` — Authenticate and issue HttpOnly session + CSRF token
- `POST /api/v1/auth/mfa/setup` | `/enable` | `/verify` — Initial TOTP MFA enrollment & challenge (`/setup` is blocked once MFA is enabled)
- `POST /api/v1/auth/mfa/re-enroll/start` | `/confirm` — Authenticated MFA secret rotation (requires verified MFA + recent re-auth)
- `POST /api/v1/auth/reauth` — Fresh password/MFA check for Super Admin sensitive actions
- `POST /api/v1/auth/forgot-password` | `/reset-password` — Tokenized password reset
- `GET /api/v1/auth/invite-info` | `POST /api/v1/auth/accept-invite` — Staff / Admin invitations
- `GET /api/v1/auth/me` — Current user, business context, permissions & feature flags
- `POST /api/v1/auth/switch-business` — Switch active business workspace
- `GET /api/v1/auth/sessions` | `DELETE /api/v1/auth/sessions/:id` — Session review & revocation
- `POST /api/v1/auth/logout` — Revoke session & clear cookie

### Business User Portal
- `POST /api/v1/business/onboarding` — Create business workspace
- `GET` / `PUT /api/v1/business/settings` & `POST/GET /settings/logo` — Business profile, GST, templates & logo
- `GET` / `POST /api/v1/business/staff` & `PATCH /staff/:membershipId` — Staff invites & RBAC
- `GET` / `POST /api/v1/business/privacy-requests` & `GET /:id/download` — Data export / closure requests
- `GET` / `POST` / `PUT` / `POST :id/archive` `/api/v1/customers` — Customer CRUD & ledger
- `GET` / `POST` / `PUT` / `POST :id/archive` `/api/v1/products` — Product/service catalog & stock
- `GET` / `POST` / `PUT` / `DELETE` `/api/v1/invoices` — Draft lifecycle
- `POST /api/v1/invoices/:id/issue` | `/cancel` | `/credit-note` & `GET /:id/pdf` — Issuance, corrections & PDF
- `GET` / `POST /api/v1/payments`, `POST /:id/reverse`, `POST /remind/:invoiceId`, `GET /:id/receipt/pdf`
- `GET /api/v1/reports/dashboard`, `/sales`, `/sales/export.csv`, `/sales/export.pdf`
- `GET` / `POST` / `DELETE /api/v1/expenses` — Optional feature-flagged expense tracker
- `GET` / `POST /api/v1/tickets`, `POST /:id/messages`, `POST /:id/attachments`, `GET /attachments/:id/download`

### Admin Operations Portal (`ADMIN` + MFA)
- `GET /api/v1/admin/dashboard`
- `GET /api/v1/admin/businesses` | `/:id` | `/:id/diagnostic-context`
- `POST /api/v1/admin/users/:id/send-reset`
- `GET` / `PATCH /api/v1/admin/tickets` & `POST /:id/reply`
- `GET` / `POST /api/v1/admin/access-requests`
- `GET /api/v1/admin/outbox` & `POST /:id/retry`
- `GET` / `POST` / `PATCH /api/v1/admin/announcements`
- `GET /api/v1/admin/audit`

### Super Admin Governance Portal (`SUPER_ADMIN` + MFA + Re-Auth)
- `GET /api/v1/superadmin/dashboard` & `/system-health`
- `GET /api/v1/superadmin/admins`, `POST /admins/invite`, `PATCH /admins/:id/status`
- `GET /api/v1/superadmin/access-requests`, `POST /:id/decide`, `POST /:id/revoke`
- `GET /api/v1/superadmin/privacy-requests`, `POST /:id/process`
- `GET /api/v1/superadmin/roles`
- `GET /api/v1/superadmin/settings`, `PUT /settings/:key`
- `GET /api/v1/superadmin/sessions`, `POST /:id/revoke`
- `GET /api/v1/superadmin/audit`

### Internal Background Processing (Cron / Worker)
- `GET` / `POST /api/v1/internal/outbox/process` — Atomically claims (`FOR UPDATE SKIP LOCKED`) and processes pending/stale outbox email jobs with exponential backoff; authenticated via `Authorization: Bearer <CRON_SECRET>`.
