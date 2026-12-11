ALTER TABLE "mold_stage_completion_events" ADD COLUMN "last_watch_id" TEXT;

DROP INDEX "agent_mold_watches_mold_id_stage_code_status_idx";
CREATE INDEX "agent_mold_watches_mold_id_stage_code_status_id_idx"
ON "agent_mold_watches"("mold_id", "stage_code", "status", "id");
