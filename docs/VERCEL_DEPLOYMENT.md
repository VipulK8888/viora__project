# Deploying Viora Bills to Vercel

Viora Bills is configured as a **single-origin Vercel deployment**:
- **Frontend SPA (`apps/web/dist`)** is served globally via Vercel's CDN.
- **Backend REST API (`/api/v1/*`)** runs on Vercel Serverless Functions ([api/index.ts](../api/index.ts)) using the Express modular monolith and Prisma Client (`rhel-openssl-3.0.x` binary target enabled).
- **Same-origin architecture** keeps `HttpOnly`, `SameSite=Lax`, `Secure` session cookies and CSRF protection working across all browsers without third-party cookie blocking.
- **Private file storage** automatically switches to the PostgreSQL `stored_files` table when running on Vercel (`VERCEL=1`), persisting logos, ticket attachments, and privacy exports across serverless cold starts without read-only filesystem errors.

---

## Step 1: Provision a Free Managed PostgreSQL Database

Vercel Serverless requires an external PostgreSQL database (local `.local/pgdata` does not run in the cloud). Recommended free-tier options:
- **Neon** (https://neon.tech — or install Neon directly from Vercel Marketplace Storage tab)
- **Supabase** (https://supabase.com — use the **Session/Transaction Pooler** or Direct PostgreSQL URI)

Copy your PostgreSQL connection string (`DATABASE_URL`), for example:
```text
postgresql://USER:PASSWORD@HOST/viora_bills?sslmode=require
```

---

## Step 2: Push Your Repository to GitHub

```bash
cd C:\Users\Vipul_kumawat\Documents\vipul_github\viora__project
git push -u origin main
```

---

## Step 3: Import & Configure in Vercel

1. Go to **https://vercel.com/new** and import **`VipulK8888/viora__project`**.
2. Leave **Root Directory** as `.` (repo root). Vercel automatically reads [vercel.json](../vercel.json).
3. Add these **Environment Variables** in Vercel Project Settings:

| Variable | Value / Example | Notes |
| --- | --- | --- |
| `DATABASE_URL` | `postgresql://...sslmode=require` | Required managed PostgreSQL connection string |
| `SESSION_SECRET` | Random 48+ char string | Required in production (startup fails if missing) |
| `MFA_ENCRYPTION_KEY` | Random 48+ char string | Required in production (startup fails if missing) |
| `CRON_SECRET` | Random 32+ char string | Required for Vercel Cron (`GET/POST /api/v1/internal/outbox/process`) |
| `ENABLE_MFA` | `true` (default in prod) | Enforces TOTP MFA for Admins/Super Admins and MFA-enrolled users |
| `VERCEL_AUTO_SEED` | `false` (keep unset in prod) | Only for disposable demo environments; never auto-seed production data |
| `ENABLE_DEMO_QUICKFILL` | `false` (default in prod) | Keep `false` in production so demo credentials & preview tokens are hidden |
| `MAIL_DRIVER` | `outbox` or `smtp` | Set `smtp` + `SMTP_HOST/PORT/USER/PASS` for real emails; keep `outbox` for demo |

4. Click **Deploy**!

---

## Step 4: Verify Live Deployment

Once deployed to `https://your-project.vercel.app`:
- Health check: `https://your-project.vercel.app/api/v1/health` → `{"status":"ok","database":"connected"}`
- Web Portals: `https://your-project.vercel.app/login`
- Background Outbox Cron: `vercel.json` schedules `/api/v1/internal/outbox/process` daily (`0 0 * * *`, compatible with Vercel Hobby; on Vercel Pro or via an external scheduler you can trigger it every 5 minutes) using `CRON_SECRET` (`Authorization: Bearer <CRON_SECRET>`). Workers claim jobs atomically with `FOR UPDATE SKIP LOCKED`, explicit `locked_by` ownership, a 60s lease, bounded retries (`max_attempts`), 5s/10s SMTP timeouts, and an 8s per-invocation batch budget.
  - **Delivery Semantics:** Outbox processing provides **at-least-once** delivery, not exactly-once SMTP delivery. If a worker crashes or loses network connectivity after an SMTP server accepts a message but before the database `COMPLETED` commit, or if delivery exceeds the 60s lease, another worker may reclaim and re-send the email.
- OpenAPI Swagger Docs (`/api/v1/docs`) are intentionally disabled when `NODE_ENV=production`.

---

## Step 5: Backup & Restore Procedures

1. **Logical Backup (`pg_dump`):** Schedule daily encrypted backups of PostgreSQL (including `stored_files` when `STORAGE_DRIVER=database`):
   ```bash
   pg_dump "$DATABASE_URL" --format=custom --no-owner --no-acl -f viora-bills-$(date +%F).dump
   ```
2. **Restore Drill (`pg_restore`):** Restore into a clean target database before cutover:
   ```bash
   pg_restore --clean --if-exists --no-owner --no-acl --dbname="$TARGET_DATABASE_URL" viora-bills-YYYY-MM-DD.dump
   ```
3. **Key Continuity:** Always retain `MFA_ENCRYPTION_KEY` in your secrets manager alongside backups; rotating it without re-encrypting `users.mfa_secret_encrypted` invalidates existing TOTP secrets.

### Optional CLI Deployment
If you have Node.js installed, you can also deploy directly via Vercel CLI:
```bash
npx vercel login
npx vercel --prod
```


## Versioned database deployment

Deployments now use `prisma migrate deploy`, never `db push`. The initial migration creates the complete current schema, including invoice PDF revisions and outbox leases. New databases apply it automatically.

Existing databases created using `db push` require a one-time baseline before the next deployment. Back up the database and compare its schema with `apps/api/prisma/schema.prisma` using Prisma migrate diff. Review and apply any required schema differences first. Only after confirming the database matches the baseline, run `npx prisma migrate resolve --applied 20261130000000_baseline --schema apps/api/prisma/schema.prisma`. Do not mark the baseline applied on an empty or mismatched database. No existing database is automatically baselined.

For subsequent schema changes, create and review a new migration in an isolated development database with `prisma migrate dev`. Commit the migration SQL alongside the schema changes. Test migration deployment against a disposable database and a restored backup before production rollout.
