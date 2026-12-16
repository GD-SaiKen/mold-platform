import { dateValue } from '@/common/time/date-field'
import type { AuthoritativeBackupWriter } from '@/common/import/import-artifacts'
import type { Prisma, PrismaClient } from '@/generated/prisma/client'
import { CredentialService } from '@/modules/auth/credential.service'
import { mapLegacySnapshot, type ImportData } from './legacy-mapping'
import { readImportedData, reconcileLegacy } from './legacy-reconciliation'
import {
  clearLegacyTarget,
  collectLegacyReplacementBackup,
  type LegacyReplacementBackup,
} from './legacy-replacement'
import type { LegacySnapshot } from './legacy-snapshot'

export type LegacyImportMode = 'check' | 'apply' | 'replace'

export interface LegacyReplacementOptions {
  password: string
  writeBackup: AuthoritativeBackupWriter<LegacyReplacementBackup>
}

interface LegacyImportInput {
  digest: string
  snapshot: LegacySnapshot
  mode: LegacyImportMode
  asOf: string
  replacement?: LegacyReplacementOptions
}

async function createReplacementHashes(snapshot: LegacySnapshot, password: string) {
  const credentials = new CredentialService()
  const hashes = new Map<string, string>()
  let verified = 0

  for (const row of snapshot.users) {
    const id = typeof row.id === 'string' ? row.id : ''
    const hash = await credentials.hashNew(password)
    hashes.set(id, hash)
    if (await credentials.verify(password, hash, null)) verified += 1
  }

  if (verified !== snapshot.users.length) throw new Error('统一密码散列校验失败')
  return { hashes, verified }
}

async function writeLegacyData(
  tx: Prisma.TransactionClient,
  input: Pick<LegacyImportInput, 'digest' | 'asOf'>,
  data: ImportData,
  expected: ReturnType<typeof reconcileLegacy>,
) {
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
}

export async function importLegacy(prisma: PrismaClient | null, input: LegacyImportInput) {
  if (input.mode === 'replace' && !input.replacement) throw new Error('replace 模式需要替换配置')
  const replacementCredentials = input.mode === 'replace'
    ? await createReplacementHashes(input.snapshot, input.replacement!.password)
    : undefined
  const data = mapLegacySnapshot(input.snapshot, replacementCredentials
    ? { replacementPasswordHashes: replacementCredentials.hashes }
    : undefined)
  const expected = reconcileLegacy(data, input.asOf)
  const anomalyCounts: Record<string, number> = {}
  for (const item of data.anomalies) {
    const key = item.entity + '.' + item.field
    anomalyCounts[key] = (anomalyCounts[key] ?? 0) + 1
  }
  const report = {
    digest: input.digest,
    mode: input.mode,
    asOf: input.asOf,
    expected,
    anomalyCounts,
    anomalyReferences: data.anomalies.map(({ entity, sourceId, field }) => ({ entity, sourceId, field })),
    identityReview: data.identityReview,
    deltas: data.deltas,
    errors: data.errors,
    credentialReset: replacementCredentials
      ? { accounts: input.snapshot.users.length, verified: replacementCredentials.verified }
      : undefined,
  }
  if (data.errors.length) return { ...report, status: 'blocked' as const }
  if (input.mode === 'check') return { ...report, status: 'checked' as const }
  if (!prisma) throw new Error(`${input.mode} 模式需要配置独立的目标数据库`)

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1::int FROM pg_advisory_xact_lock(146267827)`

    if (input.mode === 'replace') {
      if (await tx.maintenanceIdentity.findFirst({ select: { maintenanceAccountId: true } })) {
        throw new Error('维护账号已进入统一凭据切换，禁止全量替换主账号快照')
      }
      const previous = await collectLegacyReplacementBackup(tx)
      await input.replacement!.writeBackup(previous)
      const cleared = await clearLegacyTarget(tx)
      await writeLegacyData(tx, input, data, expected)
      const target = reconcileLegacy(await readImportedData(tx, input.digest), input.asOf)
      if (JSON.stringify(expected) !== JSON.stringify(target)) throw new Error('导入后对账不一致，事务已回滚')
      return { ...report, status: 'replaced' as const, previous: previous.counts, cleared, target }
    }

    const existing = await tx.legacyImportBatch.findUnique({ where: { digest: input.digest } })
    if (existing) return { ...report, status: 'already-applied' as const, target: existing.counts }
    const occupied = await tx.$queryRaw<{ populated: boolean }[]>`
      SELECT EXISTS (SELECT 1 FROM users UNION ALL SELECT 1 FROM molds UNION ALL SELECT 1 FROM repair_orders
        UNION ALL SELECT 1 FROM sessions UNION ALL SELECT 1 FROM legacy_import_batches UNION ALL SELECT 1 FROM audit_logs
        UNION ALL SELECT 1 FROM repair_monthly_sequences) AS populated`
    if (occupied[0]?.populated) {
      return {
        ...report,
        status: 'blocked' as const,
        errors: [...report.errors, { entity: 'database', sourceId: '', field: 'target', reason: 'target-not-empty' }],
      }
    }
    await writeLegacyData(tx, input, data, expected)
    const target = reconcileLegacy(await readImportedData(tx, input.digest), input.asOf)
    if (JSON.stringify(expected) !== JSON.stringify(target)) throw new Error('导入后对账不一致，事务已回滚')
    return { ...report, status: 'applied' as const, target }
  }, { timeout: 120_000, maxWait: 10_000 })
}
