-- CreateEnum
CREATE TYPE "AgentMoldWatchStatus" AS ENUM ('pending', 'matched', 'cancelled');

-- CreateTable
CREATE TABLE "mold_stage_completion_events" (
    "id" TEXT NOT NULL,
    "mold_id" TEXT NOT NULL,
    "stage_code" TEXT NOT NULL,
    "stage_version" INTEGER NOT NULL,
    "complete_date" TEXT NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ(3),

    CONSTRAINT "mold_stage_completion_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_mold_watches" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "mold_id" TEXT NOT NULL,
    "mold_code" TEXT NOT NULL,
    "stage_code" TEXT NOT NULL,
    "stage_name" TEXT NOT NULL,
    "stage_version" INTEGER NOT NULL,
    "status" "AgentMoldWatchStatus" NOT NULL DEFAULT 'pending',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "matched_at" TIMESTAMPTZ(3),

    CONSTRAINT "agent_mold_watches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_notifications" (
    "id" TEXT NOT NULL,
    "watch_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "mold_id" TEXT NOT NULL,
    "mold_code" TEXT NOT NULL,
    "stage_code" TEXT NOT NULL,
    "stage_name" TEXT NOT NULL,
    "complete_date" TEXT NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "mold_stage_completion_events_processed_at_occurred_at_idx" ON "mold_stage_completion_events"("processed_at", "occurred_at");

-- CreateIndex
CREATE UNIQUE INDEX "mold_completion_events_stage_version_key" ON "mold_stage_completion_events"("mold_id", "stage_code", "stage_version");

-- CreateIndex
CREATE INDEX "agent_mold_watches_user_id_created_at_idx" ON "agent_mold_watches"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "agent_mold_watches_mold_id_stage_code_status_idx" ON "agent_mold_watches"("mold_id", "stage_code", "status");

-- CreateIndex
CREATE UNIQUE INDEX "agent_notifications_watch_id_key" ON "agent_notifications"("watch_id");

-- CreateIndex
CREATE INDEX "agent_notifications_user_id_created_at_idx" ON "agent_notifications"("user_id", "created_at");

-- AddForeignKey
ALTER TABLE "mold_stage_completion_events" ADD CONSTRAINT "mold_stage_completion_events_mold_id_fkey" FOREIGN KEY ("mold_id") REFERENCES "molds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_mold_watches" ADD CONSTRAINT "agent_mold_watches_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_mold_watches" ADD CONSTRAINT "agent_mold_watches_mold_id_fkey" FOREIGN KEY ("mold_id") REFERENCES "molds"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_notifications" ADD CONSTRAINT "agent_notifications_watch_id_fkey" FOREIGN KEY ("watch_id") REFERENCES "agent_mold_watches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_notifications" ADD CONSTRAINT "agent_notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
