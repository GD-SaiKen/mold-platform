import type { PrismaClient } from '@/generated/prisma/client'
import { dateValue } from '@/common/time/date-field'
import { mapLegacySnapshot } from './legacy-mapping'
import { readImportedData, reconcileLegacy } from './legacy-reconciliation'
import type { LegacySnapshot } from './legacy-snapshot'

export async function importLegacy(
  prisma: PrismaClient | null, input: { digest: string; snapshot: LegacySnapshot; mode: 'check' | 'apply'; asOf: string },
) {
  const data = mapLegacySnapshot(input.snapshot)
  const expected = reconcileLegacy(data, input.asOf)
  const anomalyCounts: Record<string, number> = {}
  for (const item of data.anomalies) {
    const key = item.entity + '.' + item.field
    anomalyCounts[key] = (anomalyCounts[key] ?? 0) + 1
  }
  const report = {
    digest: input.digest, asOf: input.asOf,
    expected, anomalyCounts, anomalyReferences: data.anomalies.map(({ entity, sourceId, field }) => ({ entity, sourceId, field })),
    identityReview: data.identityReview, deltas: data.deltas, errors: data.errors,
  }
  if (data.errors.length) return { ...report, status: 'blocked' as const }
  if (input.mode === 'check') return { ...report, status: 'checked' as const }
  if (!prisma) throw new Error('apply 模式需要配置独立的目标数据库')
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1::int FROM pg_advisory_xact_lock(146267827)`
    const existing = await tx.legacyImportBatch.findUnique({ where: { digest: input.digest } })
    if (existing) return { ...report, status: 'already-applied' as const, target: existing.counts }
    const occupied = await tx.$queryRaw<{ populated: boolean }[]>`
      SELECT EXISTS (SELECT 1 FROM users UNION ALL SELECT 1 FROM molds UNION ALL SELECT 1 FROM repair_orders
        UNION ALL SELECT 1 FROM sessions UNION ALL SELECT 1 FROM legacy_import_batches UNION ALL SELECT 1 FROM audit_logs
        UNION ALL SELECT 1 FROM repair_monthly_sequences) AS populated`
    if (occupied[0]?.populated) {
      return { ...report, status: 'blocked' as const,
        errors: [...report.errors, { entity: 'database', sourceId: '', field: 'target', reason: 'target-not-empty' }] }
    }
    await tx.legacyImportBatch.create({ data: { digest: input.digest, asOf: dateValue(input.asOf)!, counts: expected } })
    await tx.user.createMany({ data: data.users })
    await tx.mold.createMany({ data: data.molds })
    await tx.moldAssignment.createMany({ data: data.assignments })
    await tx.moldStage.createMany({ data: data.stages })
    await tx.repairOrder.createMany({ data: data.repairs.map((repair) => ({ ...repair, originalId: null })) })
    for (const repair of data.repairs) if (repair.originalId) {
      await tx.repairOrder.update({ where: { id: repair.id }, data: { originalId: repair.originalId, updatedAt: repair.updatedAt } })
    }
    const monthSequences = new Map<string, number>()
    for (const item of data.repairs) {
      const match = /^Z(\d{2})(0[1-9]|1[0-2])-(\d{3,})$/.exec(item.no)
      if (!match) continue
      const key = input.asOf.slice(0, 2) + match[1] + '-' + match[2]
      monthSequences.set(key, Math.max(monthSequences.get(key) ?? 0, Math.min(Number(match[3]), 2_147_483_646)))
    }
    await tx.repairMonthlySequence.createMany({ data: [...monthSequences].map(([month, value]) => ({ month, value })) })
    await tx.auditLog.createMany({ data: data.audit })
    await tx.legacyIdMap.createMany({ data: data.mappings.map((row) => ({ ...row, digest: input.digest })) })
    await tx.legacyAnomaly.createMany({ data: data.anomalies.map((row) => ({ ...row, digest: input.digest })) })
    const target = reconcileLegacy(await readImportedData(tx, input.digest), input.asOf)
    if (JSON.stringify(expected) !== JSON.stringify(target)) throw new Error('导入后对账不一致，事务已回滚')
    return { ...report, status: 'applied' as const, target }
  }, { timeout: 120_000, maxWait: 10_000 })
}
