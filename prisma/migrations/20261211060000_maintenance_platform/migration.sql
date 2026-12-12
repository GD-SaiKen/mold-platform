-- CreateTable
CREATE TABLE "maintenance_accounts" (
    "id" TEXT NOT NULL,
    "position" BIGSERIAL NOT NULL,
    "payload" JSONB NOT NULL,

    CONSTRAINT "maintenance_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_orders" (
    "id" TEXT NOT NULL,
    "position" BIGSERIAL NOT NULL,
    "payload" JSONB NOT NULL,
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "maintenance_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_attendance" (
    "month" TEXT NOT NULL,
    "payload" JSONB NOT NULL,

    CONSTRAINT "maintenance_attendance_pkey" PRIMARY KEY ("month")
);

-- CreateTable
CREATE TABLE "maintenance_sessions" (
    "digest" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "maintenance_sessions_pkey" PRIMARY KEY ("digest")
);

-- CreateTable
CREATE TABLE "maintenance_imports" (
    "digest" TEXT NOT NULL,
    "imported_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "maintenance_imports_pkey" PRIMARY KEY ("digest")
);

-- CreateIndex
CREATE UNIQUE INDEX "maintenance_accounts_position_key" ON "maintenance_accounts"("position");

-- CreateIndex
CREATE UNIQUE INDEX "maintenance_orders_position_key" ON "maintenance_orders"("position");

-- CreateIndex
CREATE INDEX "maintenance_sessions_user_id_idx" ON "maintenance_sessions"("user_id");

-- CreateIndex
CREATE INDEX "maintenance_sessions_expires_at_idx" ON "maintenance_sessions"("expires_at");

-- AddForeignKey
ALTER TABLE "maintenance_sessions" ADD CONSTRAINT "maintenance_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "maintenance_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;
