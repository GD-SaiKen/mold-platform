CREATE TABLE "mcp_identities" (
  "id" TEXT NOT NULL,
  "issuer" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "mcp_identities_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "mcp_identities_issuer_subject_key" ON "mcp_identities"("issuer", "subject");
CREATE INDEX "mcp_identities_user_id_idx" ON "mcp_identities"("user_id");
ALTER TABLE "mcp_identities" ADD CONSTRAINT "mcp_identities_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
