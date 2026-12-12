ALTER TABLE "molds" ADD COLUMN "legacy_position" INTEGER;
ALTER TABLE "users" ADD COLUMN "legacy_position" INTEGER, ADD COLUMN "legacy_role" TEXT;

WITH positions AS (
  SELECT DISTINCT ON (mapping.target_id) mapping.target_id, mapping.source_order
  FROM legacy_id_maps mapping
  JOIN legacy_import_batches batch ON batch.digest = mapping.digest
  WHERE mapping.entity = 'mold'
  ORDER BY mapping.target_id, batch.imported_at DESC
)
UPDATE molds SET legacy_position = positions.source_order
FROM positions WHERE molds.id = positions.target_id;

WITH positions AS (
  SELECT DISTINCT ON (mapping.target_id) mapping.target_id, mapping.source_order
  FROM legacy_id_maps mapping
  JOIN legacy_import_batches batch ON batch.digest = mapping.digest
  WHERE mapping.entity = 'user'
  ORDER BY mapping.target_id, batch.imported_at DESC
)
UPDATE users SET legacy_position = positions.source_order
FROM positions WHERE users.id = positions.target_id;

-- Prior imports recorded the raw strings as anomalies and stored only flags on stages.
WITH dates AS (
  SELECT mapping.target_id, jsonb_object_agg(anomaly.field, anomaly.raw) AS originals
  FROM legacy_id_maps mapping
  JOIN legacy_anomalies anomaly ON anomaly.digest = mapping.digest
    AND anomaly.source_id = mapping.source_id AND anomaly.entity = mapping.entity
  JOIN mold_stages stage ON stage.id = mapping.target_id AND stage.version = 1
  WHERE mapping.entity = 'moldStage' AND jsonb_typeof(anomaly.raw) = 'string'
  GROUP BY mapping.target_id
)
UPDATE mold_stages SET legacy_date_info = mold_stages.legacy_date_info || dates.originals
FROM dates WHERE mold_stages.id = dates.target_id AND mold_stages.legacy_date_info IS NOT NULL;

UPDATE molds SET remark = customer
WHERE legacy_position IS NOT NULL AND version = 1 AND remark = '' AND customer IS NOT NULL;
