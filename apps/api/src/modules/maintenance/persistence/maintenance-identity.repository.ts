/**
 * @file 维护账号绑定仓储
 * @description 保存核验批次与人员关联，隔离旧凭据字段
 * @author Codex
 * @date 2026-12-16
 */
import { Injectable } from '@nestjs/common'
import type { Prisma } from '@/generated/prisma/client'
import { PrismaService } from '@/common/prisma/prisma.service'
import type { MaintenanceRow } from '@/modules/maintenance/maintenance-snapshot'

export async function lockMaintenance(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(3100, 1)`
}

@Injectable()
export class MaintenanceIdentityRepository {
  constructor(private readonly prisma: PrismaService) {}

  review<T>(work: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.prisma.$transaction(work, { isolationLevel: 'RepeatableRead', timeout: 15_000 })
  }

  apply<T>(work: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1::int FROM pg_advisory_xact_lock(146267827)`
      await lockMaintenance(tx)
      return work(tx)
    }, { timeout: 60_000 })
  }

  personnel(tx: Prisma.TransactionClient) {
    return tx.$queryRaw<{ id: string; payload: MaintenanceRow }[]>`
      SELECT id, payload - 'passwordHash' - 'salt' AS payload FROM maintenance_accounts ORDER BY id`
  }

  async retireLegacy(tx: Prisma.TransactionClient, id: string, activatePending: boolean) {
    await tx.maintenanceSession.deleteMany({ where: { userId: id } })
    const removed = activatePending ? ['passwordHash', 'salt', 'disabled', 'pendingIdentityReview'] : ['passwordHash', 'salt']
    await tx.$executeRaw`UPDATE maintenance_accounts SET payload = payload - ${removed}::text[] WHERE id = ${id}`
  }

  forUsername(tx: Prisma.TransactionClient, username: string) {
    return tx.maintenanceIdentity.findFirst({ where: { user: { username } },
      select: { userId: true, status: true, account: { select: { id: true, payload: true } } } })
  }

  forUser(tx: Prisma.TransactionClient, userId: string) {
    return tx.maintenanceIdentity.findUnique({ where: { userId },
      select: { userId: true, status: true, account: { select: { id: true, payload: true } } } })
  }
}
