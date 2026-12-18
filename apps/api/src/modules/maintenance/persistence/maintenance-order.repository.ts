/** 按单存储边界；调用方必须已持有 lockMaintenance。 */
import { ConflictException, Injectable } from '@nestjs/common'
import type { Prisma } from '@/generated/prisma/client'

@Injectable()
export class MaintenanceOrderRepository {
  find(tx: Prisma.TransactionClient, id: string | undefined, site: string) {
    return tx.maintenanceOrder.findFirst({ where: { id, deletedAt: null, OR: [{ site }, { site: null }] } })
  }

  async persist(tx: Prisma.TransactionClient, id: string, site: string, expectedVersion: number | null,
    data: Prisma.MaintenanceOrderUncheckedCreateInput) {
    if (expectedVersion === null) return tx.maintenanceOrder.create({ data })
    const { id: ignoredId, position: ignoredPosition, ...update } = data
    void ignoredId; void ignoredPosition
    const changed = await tx.maintenanceOrder.updateMany({ where: {
      id, version: expectedVersion, deletedAt: null, OR: [{ site }, { site: null }],
    }, data: update })
    if (changed.count !== 1) throw new ConflictException('工单已被修改，请刷新后重试')
  }
}
