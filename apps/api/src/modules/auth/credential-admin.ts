/**
 * @file 凭据管理运维命令
 * @description 仅由受信任的部署机操作系统账号运行，不读取或打印密码
 * @author Codex
 * @date 2026-12-16
 */
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { HttpException } from '@nestjs/common'
import { config } from 'dotenv'

import { PrismaService } from '@/common/prisma/prisma.service'
import { AuditService } from '@/modules/audit/audit.service'
import { AccountCredentialRepository } from '@/modules/auth/persistence/account-credential.repository'

import { AuthService } from './auth.service'
import { CredentialService } from './credential.service'

async function main() {
  config({ path: [resolve('.env'), resolve('../../.env')], quiet: true })
  const [action, ...args] = process.argv.slice(2)
  const { values } = parseArgs({ args, options: {
    'target-id': { type: 'string' }, 'actor-id': { type: 'string' },
    enabled: { type: 'string' }, operator: { type: 'string' },
  } })
  const id = values['target-id']?.trim()
  const operator = values.operator?.trim()
  const actorId = values['actor-id']?.trim()
  const enabled = values.enabled
  if (!id || !((action === 'grant' && operator && operator.length <= 120)
    || (action === 'set-enabled' && actorId && (enabled === 'true' || enabled === 'false')))) {
    throw new Error('参数格式无效：需要 grant --target-id --operator，或 set-enabled --actor-id --target-id --enabled true|false')
  }
  const prisma = new PrismaService()
  const accounts = new AccountCredentialRepository()
  const audit = new AuditService()
  try {
    if (action === 'grant' && operator) {
      await prisma.$transaction(async (tx) => {
        await accounts.lockAccounts(tx, [id])
        const target = await tx.user.findFirst({ where: { id, enabled: true, moldAccess: true }, select: { canManageCredentials: true } })
        if (!target) throw new HttpException('目标账号未启用或无新模准入', 400)
        if (target.canManageCredentials) return
        await tx.user.update({ where: { id }, data: { canManageCredentials: true } })
        await audit.append(tx, { entity: 'user', entityId: id, action: 'grantCredentialManagement',
          actorName: operator, changes: { source: 'deployment-cli' } })
      })
    } else if (actorId) {
      await new AuthService(prisma, new CredentialService(), audit, accounts).setAccountEnabled(actorId, id, enabled === 'true')
    }
    console.log('凭据管理操作成功')
  } finally {
    await prisma.$disconnect()
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof HttpException ? error.message : '凭据管理操作失败，请检查参数和数据库连接')
  process.exitCode = 1
})
