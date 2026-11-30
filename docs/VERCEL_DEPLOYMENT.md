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
| `SESSION_SECRET` | Random 48+ char string | Required for session security |
| `MFA_ENCRYPTION_KEY` | Random 48+ char string | Required for encrypting TOTP MFA secrets |
| `VERCEL_AUTO_SEED` | `true` | Automatically pushes schema & seeds demo accounts on deploy |
| `ENABLE_DEMO_QUICKFILL` | `true` (demo) or `false` (strict prod) | Shows quick-fill demo accounts & outbox email verification link on login/register |
| `MAIL_DRIVER` | `outbox` or `smtp` | Set `smtp` + `SMTP_HOST/PORT/USER/PASS` for real emails; keep `outbox` for demo |

4. Click **Deploy**!

---

## Step 4: Verify Live Deployment

Once deployed to `https://your-project.vercel.app`:
- Health check: `https://your-project.vercel.app/api/v1/health` → `{"status":"ok","database":"connected"}`
- OpenAPI Swagger Docs: `https://your-project.vercel.app/api/v1/docs`
- Web Portals: `https://your-project.vercel.app/login`

### Optional CLI Deployment
If you have Node.js installed, you can also deploy directly via Vercel CLI:
```bash
npx vercel login
npx vercel --prod
```
