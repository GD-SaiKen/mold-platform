import { mkdir, open } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { config } from 'dotenv'
import { PrismaService } from '@/common/prisma/prisma.service'
import { dateString } from '@/common/time/date-field'
import { deriveRepairStatus, repairDateFields } from '@/modules/repairs/repair-status'
import { moldRelations } from '@/modules/molds/persistence/molds.repository'

async function main() {
  config({ path: [resolve('.env'), resolve('../../.env')], quiet: true })
  const { values } = parseArgs({ options: { since: { type: 'string' }, report: { type: 'string' } } })
  if (!values.since || !/^\d{4}-\d{2}-\d{2}T.*Z$/.test(values.since) || !Number.isFinite(Date.parse(values.since))) {
    throw new Error('请传入以 UTC 表示的切换时间 --since，例如 2026-12-11T02:00:00.000Z')
  }
  const since = new Date(values.since)
  const prisma = new PrismaService()
  try {
    const result = await prisma.$transaction(async (tx) => {
      const audits = await tx.auditLog.findMany({
        where: { at: { gte: since }, action: { not: 'legacy' } }, orderBy: [{ at: 'asc' }, { id: 'asc' }],
      })
      const ids = (entity: string) => audits.filter((item) => item.entity === entity).map((item) => item.entityId)
      const changedStages = await tx.moldStage.findMany({ where: { id: { in: ids('moldStage') } }, select: { moldId: true } })
      const molds = await tx.mold.findMany({
        where: { id: { in: [...ids('mold'), ...changedStages.map((item) => item.moldId)] } }, include: moldRelations,
      })
      const repairs = await tx.repairOrder.findMany({
        where: { OR: [{ id: { in: ids('repair') } }, { originalId: { in: ids('repair') }, createdAt: { gte: since } }] },
      })
      return {
        since: since.toISOString(), exportedAt: new Date().toISOString(), audits,
        newMoldIds: audits.filter((item) => item.entity === 'mold' && item.action === 'create').map((item) => item.entityId),
        newRepairIds: repairs.filter((item) => item.createdAt >= since).map((item) => item.id),
        molds: molds.map(({ assignments, stages, ...mold }) => ({
          ...mold,
          assignments: Object.fromEntries(assignments.map((item) => [item.role, item.user?.displayName ?? item.displayName])),
          stages: stages.map((item) => ({
            ...item, planDate: dateString(item.planDate), startDate: dateString(item.startDate), completeDate: dateString(item.completeDate),
            updatedBy: item.updatedByName, updatedAt: item.reportedAt,
          })),
        })),
        repairs: repairs.map(({ orderSequence, ...item }) => ({
          ...item, ...Object.fromEntries(repairDateFields.map((key) => [key, dateString(item[key])])),
          reporter: item.reporterName, repairer: item.repairerName, confirmer: item.confirmerName,
          status: deriveRepairStatus(item),
        })),
      }
    }, { isolationLevel: 'RepeatableRead', timeout: 60_000 })
    const content = JSON.stringify(result, null, 2) + '\n'
    if (values.report) {
      await mkdir(dirname(resolve(values.report)), { recursive: true })
      const report = await open(values.report, 'wx', 0o600)
      try {
        await report.writeFile(content)
      } finally {
        await report.close()
      }
    } else {
      process.stdout.write(content)
    }
  } finally {
    await prisma.$disconnect()
  }
}

main().catch(() => {
  console.error('导出失败。请确认数据库连接、--since 和报告路径')
  process.exitCode = 1
})
