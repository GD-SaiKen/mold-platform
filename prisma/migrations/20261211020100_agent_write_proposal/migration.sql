CREATE TYPE "AgentWriteProposalStatus" AS ENUM ('pending', 'applied', 'rejected', 'expired', 'invalidated');

CREATE TABLE "agent_write_proposals" (
  "id" TEXT NOT NULL,
  "owner_id" TEXT NOT NULL,
  "mold_id" TEXT NOT NULL,
  "mold_code" TEXT NOT NULL,
  "stage_code" TEXT NOT NULL,
  "stage_name" TEXT NOT NULL,
  "stage_version" INTEGER NOT NULL,
  "changes" JSONB NOT NULL,
  "status" "AgentWriteProposalStatus" NOT NULL DEFAULT 'pending',
  "result" JSONB,
  "reason" TEXT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  "decided_at" TIMESTAMPTZ(3),
  CONSTRAINT "agent_write_proposals_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "agent_write_proposals_owner_id_idx" ON "agent_write_proposals"("owner_id");
ALTER TABLE "agent_write_proposals" ADD CONSTRAINT "agent_write_proposals_owner_id_fkey"
  FOREIGN KEY ("owner_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
