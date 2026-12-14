import { mkdir, open } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { config } from 'dotenv'
import { requireAuthoritativeReplace, writeExclusiveJson } from '@/common/import/import-artifacts'
import { PrismaService } from '@/common/prisma/prisma.service'
import { isBusinessDate } from '@/common/time/business-date'
import { importLegacy, type LegacyImportMode, type LegacyReplacementOptions } from './legacy-import.service'
import { readLegacySnapshot } from './legacy-snapshot'

function safeError(error: unknown): string {
  return error instanceof Error && !/^\s*Invalid .*invocation/m.test(error.message)
    ? error.message
    : '迁移失败，数据库事务未写入成功'
}

async function main() {
  config({ path: resolve(__dirname, '../../../../.env'), quiet: true })
  const { values } = parseArgs({ options: {
    snapshot: { type: 'string' },
    mode: { type: 'string' },
    'as-of': { type: 'string' },
    report: { type: 'string' },
    backup: { type: 'string' },
    'confirm-authoritative-replace': { type: 'boolean', default: false },
  } })
  const {
    snapshot, mode, report, backup, 'as-of': asOf,
    'confirm-authoritative-replace': confirmed,
  } = values
  if (snapshot && mode === 'align-presentation') {
    const { snapshot: { users } } = await readLegacySnapshot(snapshot)
    const prisma = new PrismaService()
    try {
      const roles = users.filter((row): row is typeof row & { id: string; username: string; role: string } =>
        typeof row.id === 'string' && typeof row.username === 'string' && typeof row.role === 'string')
      const result = await prisma.$transaction(roles.map(({ id, username, role }) =>
        prisma.user.updateMany({ where: { id, username, legacyPosition: { not: null } }, data: { legacyRole: role } })))
      console.log(JSON.stringify({ status: 'presentation-aligned', users: result.reduce((total, { count }) => total + count, 0) }))
    } finally {
      await prisma.$disconnect()
    }
    return
  }
  if (!snapshot || !report || !asOf || !isBusinessDate(asOf) ||
    (mode !== 'check' && mode !== 'apply' && mode !== 'replace')) {
    throw new Error('参数格式为 --snapshot <路径> --mode check|apply|replace --as-of YYYY-MM-DD --report <路径>；replace 还需 --backup <路径> --confirm-authoritative-replace')
  }
  const resolvedSnapshot = resolve(snapshot)
  const resolvedReport = resolve(report)
  if (resolvedSnapshot.toLowerCase() === resolvedReport.toLowerCase()) throw new Error('报告路径须与快照路径不同')

  let replacement: LegacyReplacementOptions | undefined
  if (mode === 'replace') {
    const required = requireAuthoritativeReplace({
      confirmed: confirmed === true,
      backup,
      password: process.env.MOLD_IMPORT_PASSWORD,
    })
    const resolvedBackup = resolve(required.backup)
    if ([resolvedSnapshot, resolvedReport].some((path) => path.toLowerCase() === resolvedBackup.toLowerCase())) {
      throw new Error('备份路径须与快照和报告路径不同')
    }
    replacement = {
      password: required.password,
      writeBackup: (value) => writeExclusiveJson(resolvedBackup, value),
    }
  }

  const input = await readLegacySnapshot(resolvedSnapshot)
  await mkdir(dirname(resolvedReport), { recursive: true })
  const output = await open(resolvedReport, 'wx', 0o600)
  const prisma = mode === 'check' ? null : new PrismaService()
  try {
    try {
      const result = await importLegacy(prisma, {
        ...input,
        mode: mode as LegacyImportMode,
        asOf,
        replacement,
      })
      await output.writeFile(JSON.stringify({ source: resolvedSnapshot, ...result }, null, 2) + '\n')
      console.log(JSON.stringify({
        status: result.status,
        counts: result.expected.counts,
        anomalyCounts: result.anomalyCounts,
        identityReview: result.identityReview.length,
        errors: result.errors.length,
        report: resolvedReport,
      }))
      if (result.status === 'blocked') process.exitCode = 1
    } catch (error) {
      await output.writeFile(JSON.stringify({
        source: resolvedSnapshot,
        digest: input.digest,
        mode,
        asOf,
        status: 'failed',
        error: safeError(error),
      }, null, 2) + '\n')
      throw error
    }
  } finally {
    await output.close()
    await prisma?.$disconnect()
  }
}

main().catch((error: unknown) => {
  console.error(safeError(error))
  process.exitCode = 1
})
