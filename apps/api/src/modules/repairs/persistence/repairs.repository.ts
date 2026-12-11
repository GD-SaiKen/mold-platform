import { Injectable } from '@nestjs/common'
import { PrismaService } from '@/common/prisma/prisma.service'
import { dateValue } from '@/common/time/date-field'
import type { Prisma } from '@/generated/prisma/client'
import type { RepairQueryDto } from '../dto/repairs.dto'

const link = { select: { id: true, no: true, delFlag: true } }
const relations = { original: link, rework: link } as const satisfies Prisma.RepairOrderInclude
export type RepairRecord = Prisma.RepairOrderGetPayload<{ include: typeof relations }>

@Injectable()
export class RepairsRepository {
  constructor(private readonly prisma: PrismaService) {}

  list(query: RepairQueryDto) {
    const keyword = query.q?.trim()
    const match = keyword ? { contains: keyword, mode: 'insensitive' as const } : undefined
    return this.prisma.repairOrder.findMany({
      include: relations,
      where: {
        delFlag: 0, abnormalType: query.abnormalType, repairerId: query.repairerId, moldNo: query.moldNo,
        repairerName: query.repairerName === '未派单' ? '' : query.repairerName,
        openDate: query.from || query.to ? {
          gte: query.from ? dateValue(query.from)! : undefined, lte: query.to ? dateValue(query.to)! : undefined,
        } : undefined,
        OR: match ? [{ no: match }, { moldNo: match }, { partNo: match }, { partName: match },
          { defect: match }, { remark: match }, { reporterName: match }, { repairerName: match }, { confirmerName: match }] : undefined,
      },
    })
  }

  find(id: string, tx: Prisma.TransactionClient = this.prisma) {
    return tx.repairOrder.findFirst({ where: { id, delFlag: 0 }, include: relations })
  }

  async lock(tx: Prisma.TransactionClient, id: string) {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM repair_orders WHERE id = ${id} AND del_flag = 0 FOR UPDATE`
    return rows.length > 0
  }

  async nextNumber(tx: Prisma.TransactionClient, today: string) {
    const month = today.slice(0, 7)
    const sequence = await tx.repairMonthlySequence.upsert({
      where: { month }, create: { month, value: 1 }, update: { value: { increment: 1 } },
    })
    return 'Z' + month.slice(2).replace('-', '') + '-' + String(sequence.value).padStart(3, '0')
  }

  history(id: string) {
    return this.prisma.auditLog.findMany({
      where: { entity: 'repair', entityId: id }, orderBy: [{ at: 'desc' }, { id: 'desc' }],
      select: { id: true, action: true, actorName: true, at: true, changes: true },
    })
  }
}
