/**
 * @file 账号凭据仓储
 * @description 按稳定顺序序列化主账号的凭据及会话变更
 * @author Codex
 * @date 2026-12-16
 */
import { Injectable } from '@nestjs/common'
import { Prisma } from '@/generated/prisma/client'

@Injectable()
export class AccountCredentialRepository {
  async lockAccounts(tx: Prisma.TransactionClient, ids: string[]): Promise<void> {
    const unique = [...new Set(ids)].sort()
    if (unique.length) {
      await tx.$queryRaw`SELECT id FROM users WHERE id IN (${Prisma.join(unique)}) ORDER BY id FOR UPDATE`
    }
  }

  async revokeSessions(tx: Prisma.TransactionClient, userId: string): Promise<void> {
    await tx.session.deleteMany({ where: { userId } })
  }
}
