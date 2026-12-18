import { describe, expect, it, vi } from 'vitest'
import type { Prisma } from '@/generated/prisma/client'
import type { MaintenanceAccess } from './maintenance-access.service'
import { MaintenanceCommandService } from './maintenance-command.service'
import { MaintenanceOrderRepository } from './persistence/maintenance-order.repository'

describe('按单目标防御', () => {
  it('仓储缺ID在数据库调用前拒绝', () => {
    const findFirst = vi.fn()
    const tx = { maintenanceOrder: { findFirst } } as unknown as Prisma.TransactionClient
    expect(() => new MaintenanceOrderRepository().find(tx, undefined, '注塑')).toThrow('修模单不存在')
    expect(findFirst).not.toHaveBeenCalled()
  })
  it('非create缺ID在仓储调用前拒绝', async () => {
    const repository = new MaintenanceOrderRepository()
    const find = vi.spyOn(repository, 'find')
    const service = new MaintenanceCommandService(repository)
    await expect(service.execute({} as Prisma.TransactionClient, {} as MaintenanceAccess, { kind: 'update', body: {} })).rejects.toThrow('修模单不存在')
    expect(find).not.toHaveBeenCalled()
  })
})
