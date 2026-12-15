import { mkdir, open } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { config } from 'dotenv'
import { requireAuthoritativeReplace, writeExclusiveJson } from '@/common/import/import-artifacts'
import { PrismaService } from '@/common/prisma/prisma.service'
import { CredentialService } from '@/modules/auth/credential.service'
import { MaintenanceRepository, type MaintenanceImportOptions } from './maintenance.repository'
import { prepareMaintenanceReplacement, reconcileMaintenance } from './maintenance-replacement'
import { readMaintenanceSnapshot, type MaintenanceSnapshot } from './maintenance-snapshot'

function safeError(error: unknown): string {
  return error instanceof Error && !/^\s*Invalid .*invocation/m.test(error.message)
    ? error.message
    : '维护平台导入失败，未写入数据'
}

async function main() {
  config({ path: resolve(__dirname, '../../../../../.env'), quiet: true })
  const { values } = parseArgs({ options: {
    snapshot: { type: 'string' },
    mode: { type: 'string' },
    report: { type: 'string' },
    backup: { type: 'string' },
    'confirm-authoritative-replace': { type: 'boolean', default: false },
  } })
  const { snapshot, mode, report, backup, 'confirm-authoritative-replace': confirmed } = values
  if (!snapshot || !report || (mode !== 'check' && mode !== 'apply' && mode !== 'replace')) {
    throw new Error('参数格式为 --snapshot <3100 db.json> --mode check|apply|replace --report <路径>；replace 还需 --backup <路径> --confirm-authoritative-replace')
  }
  const resolvedSnapshot = resolve(snapshot)
  const resolvedReport = resolve(report)
  if (resolvedSnapshot.toLowerCase() === resolvedReport.toLowerCase()) throw new Error('报告路径须与快照路径不同')

  let password: string | undefined
  let importOptions: MaintenanceImportOptions = { mode: 'apply' }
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
    password = required.password
    importOptions = { mode: 'replace', writeBackup: (value) => writeExclusiveJson(resolvedBackup, value) }
  }

  const { digest, data } = await readMaintenanceSnapshot(resolvedSnapshot, {
    credentialMode: mode === 'replace' ? 'replacement' : 'legacy',
  })
  const expected = reconcileMaintenance(data)
  await mkdir(dirname(resolvedReport), { recursive: true })
  const output = await open(resolvedReport, 'wx', 0o600)
  const prisma = mode === 'check' ? null : new PrismaService()
  try {
    try {
      if (!prisma) {
        const result = { source: resolvedSnapshot, digest, mode, status: 'checked' as const, expected }
        await output.writeFile(JSON.stringify(result, null, 2) + '\n')
        console.log(JSON.stringify({ status: result.status, counts: expected, report: resolvedReport }))
        return
      }

      let prepared: MaintenanceSnapshot = data
      let credentialReset: { accounts: number; verified: number } | undefined
      if (mode === 'replace') {
        const credentials = new CredentialService()
        prepared = await prepareMaintenanceReplacement(data, password!, credentials)
        let verified = 0
        for (const account of prepared.users) {
          if (await credentials.verify(password!, String(account.passwordHash), null)) verified += 1
        }
        if (verified !== prepared.users.length) throw new Error('维护平台统一密码散列校验失败')
        credentialReset = { accounts: prepared.users.length, verified }
      }

      const imported = await new MaintenanceRepository(prisma).import(digest, prepared, importOptions)
      const result = {
        source: resolvedSnapshot,
        digest,
        mode,
        ...imported,
        expected: reconcileMaintenance(prepared),
        credentialReset,
      }
      await output.writeFile(JSON.stringify(result, null, 2) + '\n')
      console.log(JSON.stringify({ status: result.status, counts: result.target, report: resolvedReport }))
    } catch (error) {
      await output.writeFile(JSON.stringify({
        source: resolvedSnapshot,
        digest,
        mode,
        status: 'failed',
        expected,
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
