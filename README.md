# Viora Bills — Multi-Tenant Invoice & Business Billing Platform

> **Assigned By:** Viora Tech, Nashik  
> **Scope:** Full-Stack Business Billing, GST Invoicing & Three-Portal SaaS Architecture (User Portal • Admin Operations Portal • Super Admin Governance Portal)

---

## Key Highlights

- **Exact Financial Integrity (`@viora/shared`):** Uses `decimal.js` (`ROUND_HALF_UP`) for tax-exclusive/tax-inclusive pricing, line & invoice discounts, intra-state CGST+SGST vs. inter-state IGST splits, non-GST mode, optional round-off, credit notes, payment reversals, and overdue status derivation.
- **Immutable Issued Invoices & Concurrency-Safe Numbering:** Draft invoices can be edited/deleted; issuing an invoice runs inside a `Serializable` PostgreSQL transaction that atomically increments `invoice_sequences` per `(business_id, financial_year, series)`, locks business/customer snapshots, supports `Idempotency-Key` retries, and prevents duplicate numbers.
- **Three Strictly Isolated Portals:**
  1. **User Portal (`/app/*`):** Dashboard KPIs & charts, Customer Management + Ledger, Product/Service Catalog + optional Stock alerts, Invoice Builder & Live Preview, Server-generated PDF/Print/WhatsApp/Email sharing, Payments & Receipt PDFs, Daily/Monthly Sales & GST HSN Reports (CSV/PDF export), Optional Expenses module, Business Settings + Logo + Staff RBAC + Privacy Requests, Support Tickets.
  2. **Admin Operations Portal (`/admin/*`):** Enforced TOTP MFA, Business Metadata Directory (routine tenant financial lines hidden), Support Ticket Triage & Escalation, User Password Reset Assistance, Outbox Job Monitoring & Safe Retry, Scoped Announcements, and Time-Limited Exceptional Support Access requests.
  3. **Super Admin Governance Portal (`/super-admin/*`):** Enforced TOTP MFA + Re-authentication for sensitive actions, Global Governance KPIs (distinguishing Tenant Processed Volume from Platform Revenue), Approval Workflow for Suspensions/Reactivations/Exceptional Access (with immediate session revocation), Privacy Export/Closure Processing, Admin Provisioning, RBAC Matrix, Feature Flags, and Immutable Audit Log.
- **Defense-in-Depth Security:** Argon2id password hashing, opaque `HttpOnly` cookie sessions backed by PostgreSQL (`sessions`), `X-CSRF-Token` validation, TOTP MFA (`otpauth` + AES-256-GCM encrypted secrets), private storage streaming (never static public uploads), rate limiting, Helmet headers, and Pino log redaction.

---

## Monorepo Structure

```text
├── apps/
│   ├── api/                 # Express + TypeScript + Prisma + PostgreSQL modular monolith
│   │   ├── prisma/          # Schema & idempotent demo seed
│   │   ├── src/             # Config, middleware, libs (PDFKit, crypto, outbox), domain routes
│   │   └── tests/           # Vitest + Supertest integration & tenant isolation suite
│   └── web/                 # React 19 + TypeScript + Vite + Tailwind CSS v4 frontend
│       └── src/             # AuthContext, PortalLayout, User / Admin / Super Admin pages
├── packages/
│   └── shared/              # Decimal financial engine, Indian GST states, RBAC & Zod schemas
├── docs/                    # Architecture, ERD, API Contract & UAT documentation
├── scripts/                 # Local PostgreSQL cluster manager (Windows PowerShell)
├── docker-compose.yml       # PostgreSQL 16 service definition
└── .github/workflows/ci.yml # CI pipeline (Typecheck, Tests, Build)
```

---

## Quick Start (Local Development)

### Prerequisites
- Node.js >= 20, npm >= 10
- PostgreSQL 16+ (via Docker Compose or local PostgreSQL installation)

### 1. Environment & Database
```bash
cp .env.example .env
# Option A (Docker):
docker compose up -d
# Option B (Windows local PostgreSQL 18 cluster on port 55432):
npm run db:local:start
```

### 2. Install, Push Schema & Seed
```bash
npm install
npm run db:generate
npm run db:push
npm run db:seed
```

### 3. Start API & Web Dev Servers
```bash
npm run dev
```
- **Web App:** `http://localhost:5173`
- **REST API:** `http://localhost:4000/api/v1/health`
- **Swagger / OpenAPI Docs (non-production only):** `http://localhost:4000/api/v1/docs`

---

## Seeded Prototype Accounts

| Portal | Email | Password | Notes |
| --- | --- | --- | --- |
| **User Portal (Owner)** | `owner@nashiktraders.in` | `VioraUser@123` | Nashik Precision Tech Pvt Ltd (State 27, GST Enabled) |
| **User Portal (Staff)** | `billing@nashiktraders.in` | `VioraUser@123` | `BILLING_STAFF` role (no staff/settings admin access) |
| **User Portal (Tenant 2)** | `owner@kaverisolutions.in` | `VioraUser@123` | Kaveri Cloud Solutions (State 29 — tests tenant isolation) |
| **Admin Portal** | `admin@viorabills.in` | `VioraAdmin@123` | Enforces TOTP MFA setup & verification on login |
| **Super Admin Portal** | `superadmin@viorabills.in` | `VioraSuper@123` | Enforces TOTP MFA + sensitive action re-authentication |

---

## Verification & Testing

```bash
# Run typechecking across shared, api, and web
npm run typecheck

# Run financial unit tests (@viora/shared) and PostgreSQL integration tests (@viora/api)
npm test

# Build production artifacts
npm run build
```

---

## Documentation Index

- [Vercel Cloud Deployment Guide](docs/VERCEL_DEPLOYMENT.md)
- [System Architecture](docs/ARCHITECTURE.md)
- [Database Schema & ERD](docs/DATABASE_SCHEMA.md)
- [REST API Contract](docs/API_CONTRACT.md)
- [Testing & UAT Plan](docs/TESTING_AND_UAT.md)
