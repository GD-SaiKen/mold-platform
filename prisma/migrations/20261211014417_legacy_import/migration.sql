-- AlterTable
ALTER TABLE "molds" ADD COLUMN     "customer" TEXT;

-- CreateTable
CREATE TABLE "legacy_import_batches" (
    "digest" TEXT NOT NULL,
    "as_of" DATE NOT NULL,
    "imported_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "counts" JSONB NOT NULL,

    CONSTRAINT "legacy_import_batches_pkey" PRIMARY KEY ("digest")
);

-- CreateTable
CREATE TABLE "legacy_id_maps" (
    "digest" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "source_id" TEXT NOT NULL,
    "target_id" TEXT NOT NULL,
    "source_order" INTEGER NOT NULL,

    CONSTRAINT "legacy_id_maps_pkey" PRIMARY KEY ("digest","entity","source_id")
);

-- CreateTable
CREATE TABLE "legacy_anomalies" (
    "digest" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "source_id" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "raw" JSONB NOT NULL,

    CONSTRAINT "legacy_anomalies_pkey" PRIMARY KEY ("digest","entity","source_id","field")
);

-- CreateIndex
CREATE INDEX "legacy_id_maps_entity_target_id_idx" ON "legacy_id_maps"("entity", "target_id");

-- AddForeignKey
ALTER TABLE "legacy_id_maps" ADD CONSTRAINT "legacy_id_maps_digest_fkey" FOREIGN KEY ("digest") REFERENCES "legacy_import_batches"("digest") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legacy_anomalies" ADD CONSTRAINT "legacy_anomalies_digest_fkey" FOREIGN KEY ("digest") REFERENCES "legacy_import_batches"("digest") ON DELETE RESTRICT ON UPDATE CASCADE;
