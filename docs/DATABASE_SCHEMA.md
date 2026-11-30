# Database Schema & Entity Relationship Diagram

Engine: **PostgreSQL** via **Prisma ORM** ([schema.prisma](../apps/api/prisma/schema.prisma))

## Logical Entity Relationship Diagram

```mermaid
erDiagram
  users ||--o{ sessions : "holds"
  users ||--o{ memberships : "joins"
  businesses ||--o{ memberships : "has"
  roles ||--o{ memberships : "assigns"
  roles ||--o{ role_permissions : "grants"
  permissions ||--o{ role_permissions : "included_in"
  businesses ||--|| business_settings : "configures"
  businesses ||--o{ customers : "owns"
  businesses ||--o{ products : "owns"
  businesses ||--o{ invoice_sequences : "tracks"
  businesses ||--o{ invoices : "issues"
  customers ||--o{ invoices : "billed_to"
  invoices ||--o{ invoice_items : "contains"
  products ||--o{ invoice_items : "referenced_by"
  invoices ||--o{ credit_notes : "adjusted_by"
  credit_notes ||--o{ credit_note_items : "contains"
  invoices ||--o{ payments : "receives"
  payments ||--o{ payment_reversals : "reversed_by"
  payments ||--o| receipts : "generates"
  businesses ||--o{ tickets : "raises"
  tickets ||--o{ ticket_messages : "contains"
  businesses ||--o{ access_requests : "subject_of"
  businesses ||--o{ privacy_requests : "requests"
```

## Key Integrity Constraints

| Table | Constraint / Index | Purpose |
| --- | --- | --- |
| `invoices` | `UNIQUE(business_id, financial_year, series, invoice_number)` | Guarantees zero duplicate invoice numbers within a business series & FY |
| `invoices` | `UNIQUE(business_id, idempotency_key)` | Safely deduplicates retried invoice issuance requests |
| `invoice_sequences` | `UNIQUE(business_id, financial_year, series)` | Atomic row-level sequence counter updated under `Serializable` isolation |
| `payments` | `UNIQUE(business_id, idempotency_key)` | Prevents double-counting on network retries |
| `memberships` | `UNIQUE(user_id, business_id)` | One active/revoked role binding per user per business |
| `customers`, `products` | `is_archived` + `archived_at` | Soft-archive instead of destructive delete so historical invoice references never break |
| `audit_events` | Indexed `(business_id, created_at)`, `(action, created_at)` | Append-only governance and financial audit trail |
