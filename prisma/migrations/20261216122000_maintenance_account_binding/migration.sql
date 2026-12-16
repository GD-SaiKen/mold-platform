CREATE TYPE "MaintenanceIdentityStatus" AS ENUM ('BOUND', 'FROZEN');

CREATE TABLE "maintenance_identity_batches" (
    "id" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "approver_id" TEXT NOT NULL,
    "applied_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "result" JSONB NOT NULL,
    CONSTRAINT "maintenance_identity_batches_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "maintenance_identities" (
    "maintenance_account_id" TEXT NOT NULL,
    "user_id" TEXT,
    "status" "MaintenanceIdentityStatus" NOT NULL,
    "batch_id" TEXT NOT NULL,
    CONSTRAINT "maintenance_identities_pkey" PRIMARY KEY ("maintenance_account_id"),
    CONSTRAINT "maintenance_bound_identity_requires_user" CHECK ("status" <> 'BOUND' OR "user_id" IS NOT NULL)
);

CREATE UNIQUE INDEX "maintenance_identities_user_id_key" ON "maintenance_identities"("user_id");

ALTER TABLE "maintenance_identities" ADD CONSTRAINT "maintenance_identities_maintenance_account_id_fkey" FOREIGN KEY ("maintenance_account_id") REFERENCES "maintenance_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "maintenance_identities" ADD CONSTRAINT "maintenance_identities_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "maintenance_identities" ADD CONSTRAINT "maintenance_identities_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "maintenance_identity_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
