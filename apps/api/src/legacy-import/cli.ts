import { mkdir, open } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { config } from 'dotenv'
import { isBusinessDate } from '@/common/time/business-date'
import { PrismaService } from '@/common/prisma/prisma.service'
import { importLegacy } from './legacy-import.service'
import { readLegacySnapshot } from './legacy-snapshot'

async function main() {
  config({ path: resolve(__dirname, '../../../../.env'), quiet: true })
  const { values } = parseArgs({ options: {
    snapshot: { type: 'string' }, mode: { type: 'string' }, 'as-of': { type: 'string' }, report: { type: 'string' },
  } })
  const { snapshot, mode, report, 'as-of': asOf } = values
  if (!snapshot || !report || !asOf || !isBusinessDate(asOf) || (mode !== 'check' && mode !== 'apply')) {
    throw new Error('参数格式为 --snapshot <路径> --mode check|apply --as-of YYYY-MM-DD --report <路径>')
  }
  if (resolve(snapshot).toLowerCase() === resolve(report).toLowerCase()) throw new Error('报告路径须与快照路径不同')
  const input = await readLegacySnapshot(snapshot)
  await mkdir(dirname(resolve(report)), { recursive: true })
  const output = await open(report, 'wx', 0o600)
  const prisma = mode === 'apply' ? new PrismaService() : null
  try {
    const result = await importLegacy(prisma, { ...input, mode, asOf })
    await output.writeFile(JSON.stringify(result, null, 2) + '\n')
    console.log(JSON.stringify({ status: result.status, counts: result.expected.counts,
      anomalyCounts: result.anomalyCounts, identityReview: result.identityReview.length, errors: result.errors.length }))
    if (result.status === 'blocked') process.exitCode = 1
  } finally {
    await output.close()
    await prisma?.$disconnect()
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error && !/^\s*Invalid .*invocation/m.test(error.message)
    ? error.message : '迁移失败，数据库事务未写入成功')
  process.exitCode = 1
})
