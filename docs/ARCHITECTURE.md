# Viora Bills — System Architecture

This implementation realizes the 10-layer Viora Bills Master System Architecture (`project_architecture.txt` & `newviora.drawio.html`):

```mermaid
flowchart TB
  subgraph L1["Layer 1: Three Isolated User Portals"]
    UP["User Portal (/app/*)<br/>Business Billing, GST, Payments, Reports"]
    AP["Admin Portal (/admin/*)<br/>Operations, Tickets, Metadata, Job Retries"]
    SP["Super Admin Portal (/super-admin/*)<br/>Governance, Approvals, RBAC, Feature Flags, Audit"]
  end

  subgraph L2["Layer 2: Frontend & Design System (apps/web)"]
    UI["React 19 + TypeScript + Vite + Tailwind CSS v4<br/>TanStack Query • React Hook Form • Zod<br/>Midnight Navy #0D1A33 • Dusk Blue #8FB4E3 • Sunset Orange #FF6A2B"]
  end

  subgraph L3["Layer 3: Shared Domain Core (packages/shared)"]
    FIN["Decimal Financial Engine (decimal.js)<br/>GST CGST/SGST/IGST • Indian FY • RBAC Permissions • Zod Schemas"]
  end

  subgraph L4["Layer 4: Central Backend Modular Monolith (apps/api)"]
    API["Express REST /api/v1 • OpenAPI Swagger<br/>Argon2id • HttpOnly Sessions • CSRF • TOTP MFA • PDFKit • Outbox Worker"]
  end

  subgraph L5["Layer 5: Database & Private Storage"]
    PG[("PostgreSQL 18 + Prisma ORM<br/>Tenant-scoped FKs, Serializable Numbering, Audit Events")]
    FS[("Private Object Storage<br/>Logos, Invoice PDFs, Ticket Attachments, Privacy Exports")]
  end

  UP --> UI
  AP --> UI
  SP --> UI
  UI -->|"HTTPS + Cookie + X-CSRF-Token"| API
  UI -.-> FIN
  API --> FIN
  API --> PG
  API --> FS
```

## Security & Boundary Controls

1. **Deny-by-Default Access Control:** Every route validates the opaque `viora_session` cookie (SHA-256 hashed in `sessions`), user status (`ACTIVE`), business status (`ACTIVE`), business role permissions, and `X-CSRF-Token` header on state-changing methods.
2. **Tenant Isolation:** Tenant ID is resolved exclusively from the authenticated session's verified `BusinessMembership` (`activeBusinessId`), never trusted from arbitrary payload IDs. Cross-tenant reads, mutations, or file downloads return `404` / `403`.
3. **Privileged Portal MFA & Boundaries:** `ADMIN` and `SUPER_ADMIN` sessions cannot enter `/api/v1/admin/*` or `/api/v1/superadmin/*` until `mfaVerifiedAt` is set via TOTP (`otpauth`). Super Admin destructive/governance actions also enforce `lastReauthAt` within 15 minutes (`428 REAUTH_REQUIRED`).
4. **Controlled Support Escalation:** Platform Admins see business metadata only (`A02`). Diagnostic invoice metadata requires an approved, time-limited `AccessRequest` (`SENSITIVE_SUPPORT_ACCESS`), and every view logs an `AuditEvent`.
5. **Financial Immutability:** Issued invoices lock `businessSnapshotJson` and `customerSnapshotJson`. Direct `PUT` or `DELETE` on issued invoices returns `409`. Corrections occur solely through `CreditNote`, `PaymentReversal`, or audited `Cancellation`.
6. **Outbox Reliability:** Email verification, password reset, invites, and payment reminders enqueue rows in `outbox_jobs`, allowing deterministic retries via Admin Operations without duplicating financial transactions.
