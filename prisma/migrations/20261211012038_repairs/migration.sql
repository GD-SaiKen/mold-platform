-- CreateTable
CREATE TABLE "repair_orders" (
    "id" TEXT NOT NULL,
    "no" TEXT NOT NULL,
    "mold_no" TEXT NOT NULL,
    "part_no" TEXT NOT NULL DEFAULT '',
    "part_name" TEXT NOT NULL DEFAULT '',
    "abnormal_type" TEXT NOT NULL DEFAULT '',
    "priority" TEXT NOT NULL DEFAULT '普通',
    "defect" TEXT NOT NULL DEFAULT '',
    "cause" TEXT NOT NULL DEFAULT '',
    "action" TEXT NOT NULL DEFAULT '',
    "remark" TEXT NOT NULL DEFAULT '',
    "open_date" DATE,
    "req_date" DATE,
    "first_reply_date" DATE,
    "reply_date" DATE,
    "arrive_date" DATE,
    "trial_date" DATE,
    "confirm_date" DATE,
    "result" TEXT,
    "reporter_id" TEXT,
    "repairer_id" TEXT,
    "confirmer_id" TEXT,
    "reporter_name" TEXT NOT NULL DEFAULT '',
    "repairer_name" TEXT NOT NULL DEFAULT '',
    "confirmer_name" TEXT NOT NULL DEFAULT '',
    "original_id" TEXT,
    "queue_no" TEXT,
    "source" TEXT,
    "source_order" INTEGER,
    "order_sequence" BIGSERIAL NOT NULL,
    "del_flag" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "create_by" TEXT,
    "update_by" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "repair_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "repair_monthly_sequences" (
    "month" TEXT NOT NULL,
    "value" INTEGER NOT NULL,

    CONSTRAINT "repair_monthly_sequences_pkey" PRIMARY KEY ("month")
);

-- CreateIndex
CREATE UNIQUE INDEX "repair_orders_no_key" ON "repair_orders"("no");

-- CreateIndex
CREATE UNIQUE INDEX "repair_orders_original_id_key" ON "repair_orders"("original_id");

-- CreateIndex
CREATE UNIQUE INDEX "repair_orders_order_sequence_key" ON "repair_orders"("order_sequence");

-- CreateIndex
CREATE INDEX "repair_orders_del_flag_open_date_idx" ON "repair_orders"("del_flag", "open_date");

-- CreateIndex
CREATE INDEX "repair_orders_mold_no_open_date_idx" ON "repair_orders"("mold_no", "open_date");

-- CreateIndex
CREATE INDEX "repair_orders_repairer_id_open_date_idx" ON "repair_orders"("repairer_id", "open_date");

-- AddForeignKey
ALTER TABLE "repair_orders" ADD CONSTRAINT "repair_orders_reporter_id_fkey" FOREIGN KEY ("reporter_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "repair_orders" ADD CONSTRAINT "repair_orders_repairer_id_fkey" FOREIGN KEY ("repairer_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "repair_orders" ADD CONSTRAINT "repair_orders_confirmer_id_fkey" FOREIGN KEY ("confirmer_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "repair_orders" ADD CONSTRAINT "repair_orders_original_id_fkey" FOREIGN KEY ("original_id") REFERENCES "repair_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
