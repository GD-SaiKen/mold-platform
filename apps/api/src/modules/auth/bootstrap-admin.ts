import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { config } from 'dotenv'
import { PrismaService } from '@/common/prisma/prisma.service'
import { CredentialService } from './credential.service'

async function main() {
  config({ path: [resolve('.env'), resolve('../../.env')], quiet: true })
  const { values: { username, name } } = parseArgs({
    options: { username: { type: 'string' }, name: { type: 'string' } },
  })
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD
  if (!username?.trim() || !name?.trim() || !password) {
    throw new Error('请传入 --username、--name，并通过 BOOTSTRAP_ADMIN_PASSWORD 提供初始密码')
  }
  const passwordHash = await new CredentialService().hashNew(password)
  const prisma = new PrismaService()
  try {
    await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1::int FROM pg_advisory_xact_lock(146267827)`
      if (await tx.user.count()) throw new Error('数据库已有账号，请使用现有管理员或按迁移流程恢复')
      await tx.user.create({
        data: { username: username.trim(), displayName: name.trim(), admin: true, mustChangePassword: true, passwordHash },
      })
    })
    console.log('初始管理员已创建，请登录后修改密码')
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error && !/^\s*Invalid .*invocation/m.test(error.message) ? error.message : '初始化管理员失败')
  process.exitCode = 1
})
