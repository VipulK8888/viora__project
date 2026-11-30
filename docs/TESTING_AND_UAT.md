# Testing, Verification & UAT Guide

## Automated Test Coverage

### 1. Financial & Tax Unit Suite (`packages/shared/tests/money.test.ts`)
- Verifies exact PRD calculation fixture (`2 x ₹500 = ₹1,000`, `₹100` discount -> `₹900` taxable, `18%` GST = `₹162` split as `₹81` CGST + `₹81` SGST -> `₹1,062` grand total; `₹600` payment leaves `₹462` partial balance).
- Verifies inter-state IGST, non-GST mode, tax-inclusive pricing, odd-paise CGST+SGST reconciliation, invoice-level flat discounts, overdue derivation, Indian Financial Year calculation (`April–March`), and INR words.

### 2. PostgreSQL API Integration & Security Suite (`apps/api/tests/api.integration.test.ts`)
- **Auth & Lifecycle:** Registration, email verification gating, Argon2id login, CSRF enforcement, onboarding.
- **Billing, Payments & Corrections:** Server-recalculated invoice totals, idempotent issuance, immutable issued invoice enforcement (`409`), partial payment, duplicate payment idempotency, overpayment rejection (`400`), payment reversal, credit note balance adjustment, and real `%PDF` stream check.
- **Concurrency Safety:** 4 parallel `POST /issue` requests under PostgreSQL `Serializable` isolation produce 4 strictly distinct sequential invoice numbers.
- **Cross-Tenant Isolation (`N02`):** Tenant 2 receives `404`/`403` attempting to read, download PDF, or record payment on Tenant 1 invoices, and `403` on Admin/Super Admin routes.
- **MFA & Governance (`A01–A03`, `S01–S03`):** Admin blocked without MFA (`403`), TOTP QR setup & verification, blocked from tenant diagnostic view without Super Admin approval, suspension approval immediately revokes tenant's active sessions (`401`).

## Backup & Restore Drill Procedure (PostgreSQL)

```bash
# Encrypted/compressed logical backup
pg_dump -h localhost -p 55432 -U viora -Fc -f viora_backup.dump viora_bills

# Restore into clean verification database
createdb -h localhost -p 55432 -U viora viora_restore_verify
pg_restore -h localhost -p 55432 -U viora -d viora_restore_verify viora_backup.dump
```
