import { Injectable } from '@nestjs/common'
import { PrismaService } from '@/common/prisma/prisma.service'
import { moldRelations } from './molds.repository'

@Injectable()
export class MoldReportsRepository {
  constructor(private readonly prisma: PrismaService) {}

  snapshot() {
    return this.prisma.$transaction(
      (tx) => tx.mold.findMany({ where: { delFlag: 0 }, include: moldRelations, orderBy: { code: 'asc' } }),
      { isolationLevel: 'RepeatableRead' },
    )
  }
}
