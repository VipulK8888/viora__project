-- CreateEnum (idempotent)
DO $$
BEGIN
    CREATE TYPE "SubscriptionPlan" AS ENUM ('FREE', 'PAID');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    CREATE TYPE "SubscriptionPaymentStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- AlterTable (idempotent)
ALTER TABLE "businesses"
    ADD COLUMN IF NOT EXISTS "subscription_expires_at" TIMESTAMP(3),
    ADD COLUMN IF NOT EXISTS "subscription_plan" "SubscriptionPlan" NOT NULL DEFAULT 'FREE';

-- AlterTable (idempotent)
ALTER TABLE "users"
    ADD COLUMN IF NOT EXISTS "birthday" TEXT,
    ADD COLUMN IF NOT EXISTS "supabase_user_id" TEXT;

-- CreateTable (idempotent)
CREATE TABLE IF NOT EXISTS "subscription_payments" (
    "id" TEXT NOT NULL,
    "business_id" TEXT NOT NULL,
    "submitted_by_user_id" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "duration_days" INTEGER NOT NULL DEFAULT 30,
    "utr_reference" TEXT NOT NULL,
    "notes" TEXT,
    "status" "SubscriptionPaymentStatus" NOT NULL DEFAULT 'PENDING',
    "reviewed_by_admin_id" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "review_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscription_payments_pkey" PRIMARY KEY ("id")
);

-- Ensure stored_files exists even on older unbaselined databases
CREATE TABLE IF NOT EXISTS "stored_files" (
    "storage_key" TEXT NOT NULL,
    "mime_type" TEXT,
    "data" BYTEA NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stored_files_pkey" PRIMARY KEY ("storage_key")
);

-- CreateIndex (idempotent)
CREATE INDEX IF NOT EXISTS "subscription_payments_business_id_created_at_idx" ON "subscription_payments"("business_id", "created_at");
CREATE INDEX IF NOT EXISTS "subscription_payments_status_created_at_idx" ON "subscription_payments"("status", "created_at");
CREATE UNIQUE INDEX IF NOT EXISTS "users_supabase_user_id_key" ON "users"("supabase_user_id");

-- AddForeignKey (idempotent)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'subscription_payments_business_id_fkey'
    ) THEN
        ALTER TABLE "subscription_payments"
            ADD CONSTRAINT "subscription_payments_business_id_fkey"
            FOREIGN KEY ("business_id") REFERENCES "businesses"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
