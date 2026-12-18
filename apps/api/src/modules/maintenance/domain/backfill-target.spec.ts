import { describe, expect, it } from 'vitest'
import { assertMaintenanceBackfillTarget } from './backfill-target'

describe('回填隔离目标校验（无网络）', () => {
  const base = 'postgresql://localhost:5432/mold_maintenance_a_20261217_test'
  it.each(['?host=remote.example', '?port=5433', '?database=production', '?sslcert=secret.pem', '#fragment'])('拒绝附加目标配置 %s', suffix => {
    expect(() => assertMaintenanceBackfillTarget(base + suffix)).toThrow()
  })
  it('拒绝非PostgreSQL协议', () => { expect(() => assertMaintenanceBackfillTarget(base.replace('postgresql:', 'https:'))).toThrow() })
  it.each(['postgresql://localhost:5432/mold_maintenance_a_20261217_test', 'postgres://127.0.0.1:5432/mold_maintenance_a_20261217_legacy_test'])('允许明确隔离目标 %s', raw => {
    expect(() => assertMaintenanceBackfillTarget(raw)).not.toThrow()
  })
  it.each(['postgresql://remote.example:5432/mold_maintenance_a_20261217_test', 'postgresql://localhost:5433/mold_maintenance_a_20261217_test', 'postgresql://localhost:5432/mold_platform'])('拒绝非允许目标 %s', raw => {
    expect(() => assertMaintenanceBackfillTarget(raw)).toThrow()
  })
})
