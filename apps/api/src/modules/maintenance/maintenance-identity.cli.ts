/**
 * @file 维护账号核验运维入口
 * @description 受限部署机操作；清单和输出不含凭据，临时密码只允许受限 stdin
 * @author Codex
 * @date 2026-12-16
 */
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { HttpException, Module } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { config } from 'dotenv'
import { z } from 'zod'

import { PrismaModule } from '@/common/prisma/prisma.module'
import { approvedBatch, batchScope, MaintenanceIdentityService } from './maintenance-identity.service'
import { MaintenanceModule } from './maintenance.module'

// 不加载 AppModule，避免运维核验启动业务后台任务。
@Module({ imports: [PrismaModule, MaintenanceModule] })
class MaintenanceIdentityCliModule {}

async function stdinPasswords(): Promise<Map<string, string>> {
  if (process.stdin.isTTY) throw new Error('临时密码不能在回显终端中输入')
  let content = ''
  process.stdin.setEncoding('utf8')
  for await (const chunk of process.stdin) {
    content += chunk
    if (content.length > 65_536) throw new Error('临时密码输入超出限制')
  }
  const result = z.record(z.string(), z.string()).parse(JSON.parse(content))
  return new Map(Object.entries(result))
}

async function main() {
  config({ path: [resolve('.env'), resolve('../../.env')], quiet: true })
  const [action, ...args] = process.argv.slice(2)
  const { values } = parseArgs({ args, options: { manifest: { type: 'string' }, 'passwords-stdin': { type: 'boolean' } } })
  if (!values.manifest || !['review', 'apply', 'freeze'].includes(action)) throw new Error('命令格式无效')
  const manifest: unknown = JSON.parse(await readFile(values.manifest, 'utf8'))
  const app = await NestFactory.createApplicationContext(MaintenanceIdentityCliModule, { logger: false, abortOnError: false })
  try {
    const service = app.get(MaintenanceIdentityService)
    const result = action === 'review' ? await service.review(batchScope.parse(manifest).ids)
      : await service.apply(approvedBatch.parse(manifest), values['passwords-stdin'] && action === 'apply' ? await stdinPasswords() : new Map(),
        action === 'freeze')
    console.log(JSON.stringify(result, null, 2))
  } finally {
    await app.close()
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof HttpException ? error.message : '维护账号核验失败，请检查命令、清单与数据库连接')
  process.exitCode = 1
})
