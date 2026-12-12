import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { config } from 'dotenv'
import { PrismaService } from '@/common/prisma/prisma.service'
import { MaintenanceRepository } from './maintenance.repository'
import { readMaintenanceSnapshot } from './maintenance-snapshot'

async function main() {
  config({ path: resolve(__dirname, '../../../../../.env'), quiet: true })
  const { values } = parseArgs({ options: { snapshot: { type: 'string' }, mode: { type: 'string' } } })
  if (!values.snapshot || !['check', 'apply'].includes(values.mode ?? '')) {
    throw new Error('参数格式为 --snapshot <3100 db.json> --mode check|apply')
  }
  const { digest, data } = await readMaintenanceSnapshot(values.snapshot)
  const prisma = values.mode === 'apply' ? new PrismaService() : null
  try {
    const status = prisma ? await new MaintenanceRepository(prisma).import(digest, data) : 'checked'
    console.log(JSON.stringify({ status, users: data.users.length, repairs: data.repairs.length,
      attendanceMonths: Object.keys(data.attendance).length }))
  } finally {
    await prisma?.$disconnect()
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error && !/^\s*Invalid .*invocation/m.test(error.message)
    ? error.message : '维护平台导入失败，未写入数据'
  console.error(message)
  process.exitCode = 1
})
