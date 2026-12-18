/** 显式隔离库演练入口；不读取dotenv，不启动业务后台任务。 */
import { assertMaintenanceBackfillTarget } from './domain/backfill-target'
import { parseArgs } from 'node:util'
import { PrismaService } from '@/common/prisma/prisma.service'
import { MaintenanceRepository } from './maintenance.repository'
import { projectOrder, projectionAnomalies, projectionFields } from './domain/order-projection'
import type { MaintenanceRow } from './maintenance-snapshot'

async function main() {
  const { values } = parseArgs({ options: { mode: { type: 'string' } } })
  if (!['check', 'apply'].includes(values.mode ?? '')) throw new Error('须指定 --mode check 或 apply')
  assertMaintenanceBackfillTarget(process.env.NODE_ENV === 'test' ? process.env.TEST_DATABASE_URL : process.env.DATABASE_URL)
  const prisma = new PrismaService()
  try {
    const repository = new MaintenanceRepository(prisma)
    const duplicates = await repository.duplicateOrderNumbers()
    if (duplicates.length) { console.log(JSON.stringify({ duplicates })); throw new Error('发现同厂重复单号，已停止；须人工核对差异，禁止自动改号') }
    let cursor = 0n
    let incomplete = false
    while (true) {
      if (values.mode === 'apply') {
        const report = await repository.backfillPage(cursor, 200)
        console.log(JSON.stringify(report, (_, value: unknown) => typeof value === 'bigint' ? value.toString() : value))
        incomplete ||= report.incomplete.length > 0
        if (report.cursor === cursor) break
        cursor = report.cursor
      } else {
        const rows = await prisma.maintenanceOrder.findMany({ where: { position: { gt: cursor } }, orderBy: { position: 'asc' }, take: 200 })
        if (!rows.length) break
        const accounts = await prisma.maintenanceAccount.findMany({ select: { id: true, payload: true } })
        const anomalies = rows.flatMap(row => projectionAnomalies(row.payload as MaintenanceRow, accounts))
        const differences = rows.filter(row => !row.backfilledAt || projectionFields.some(field => row[field] !== projectOrder(row.payload as MaintenanceRow)[field])).map(row => row.id)
        cursor = rows[rows.length - 1].position
        console.log(JSON.stringify({ cursor: cursor.toString(), differences, anomalies }))
        incomplete ||= anomalies.length > 0
      }
    }
    if (incomplete) process.exitCode = 2
  } finally { await prisma.$disconnect() }
}
void main().catch((error: unknown) => { console.error(error instanceof Error ? error.message : '回填失败'); process.exitCode = 1 })
