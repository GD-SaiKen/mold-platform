-- CreateTable
CREATE TABLE "molds" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "species" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT '',
    "part_no" TEXT NOT NULL DEFAULT '',
    "material" TEXT NOT NULL DEFAULT '',
    "product_name" TEXT NOT NULL DEFAULT '',
    "remark" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT '在制',
    "products" JSONB,
    "source_sheet" TEXT,
    "del_flag" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "create_by" TEXT,
    "update_by" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "molds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mold_assignments" (
    "mold_id" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "user_id" TEXT,
    "display_name" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "mold_assignments_pkey" PRIMARY KEY ("mold_id","role")
);

-- CreateTable
CREATE TABLE "mold_stages" (
    "id" TEXT NOT NULL,
    "mold_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "plan_date" DATE,
    "start_date" DATE,
    "complete_date" DATE,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "update_by" TEXT,
    "updated_by_name" TEXT,
    "reported_at" TIMESTAMPTZ(3),
    "legacy_date_info" JSONB,

    CONSTRAINT "mold_stages_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "molds_code_key" ON "molds"("code");

-- CreateIndex
CREATE INDEX "molds_del_flag_status_created_at_idx" ON "molds"("del_flag", "status", "created_at");

-- CreateIndex
CREATE INDEX "mold_assignments_user_id_idx" ON "mold_assignments"("user_id");

-- CreateIndex
CREATE INDEX "mold_stages_code_plan_date_idx" ON "mold_stages"("code", "plan_date");

-- CreateIndex
CREATE UNIQUE INDEX "mold_stages_mold_id_code_key" ON "mold_stages"("mold_id", "code");

-- AddForeignKey
ALTER TABLE "mold_assignments" ADD CONSTRAINT "mold_assignments_mold_id_fkey" FOREIGN KEY ("mold_id") REFERENCES "molds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mold_assignments" ADD CONSTRAINT "mold_assignments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mold_stages" ADD CONSTRAINT "mold_stages_mold_id_fkey" FOREIGN KEY ("mold_id") REFERENCES "molds"("id") ON DELETE CASCADE ON UPDATE CASCADE;
