import { Injectable } from '@nestjs/common'
import { pagination } from '@/common/http/pagination.dto'
import { PrismaService } from '@/common/prisma/prisma.service'
import { Prisma } from '@/generated/prisma/client'
import type { MoldQueryDto } from '@/modules/molds/dto/molds.dto'

export const moldRelations = {
  stages: { orderBy: { position: 'asc' } },
  assignments: { include: { user: { select: { displayName: true } } } },
} as const satisfies Prisma.MoldInclude

export type MoldRecord = Prisma.MoldGetPayload<{ include: typeof moldRelations }>

@Injectable()
export class MoldsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: MoldQueryDto, userId: string, originalOrder = false) {
    const keyword = query.q?.trim()
    const match = keyword ? { contains: keyword, mode: 'insensitive' as const } : undefined
    const where: Prisma.MoldWhereInput = {
      delFlag: 0, status: query.status,
      assignments: query.mine ? { some: { userId } } : undefined,
      OR: match ? [{ code: match }, { species: match }, { partNo: match }, { productName: match }] : undefined,
    }
    return this.prisma.$transaction([
      this.prisma.mold.findMany({
        where, ...pagination(query), include: moldRelations, orderBy: originalOrder
          ? [{ legacyPosition: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }, { id: 'asc' }]
          : [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
      this.prisma.mold.count({ where }),
    ], { isolationLevel: 'RepeatableRead' })
  }

  findByCode(code: string, userId?: string) {
    return this.prisma.mold.findFirst({
      where: { code, delFlag: 0, assignments: userId ? { some: { userId } } : undefined },
      include: moldRelations,
    })
  }

  find(id: string, tx: Prisma.TransactionClient = this.prisma) {
    return tx.mold.findFirst({ where: { id, delFlag: 0 }, include: moldRelations })
  }

  async lockActiveMold(tx: Prisma.TransactionClient, id: string): Promise<boolean> {
    const records = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM molds WHERE id = ${id} AND del_flag = 0 FOR UPDATE`
    return records.length === 1
  }
}
