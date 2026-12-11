import { Injectable } from '@nestjs/common'
import { pagination, type PaginationDto } from '@/common/http/pagination.dto'
import { PrismaService } from '@/common/prisma/prisma.service'
import type { AgentMoldWatchStatus, Prisma } from '@/generated/prisma/client'
import type { StageCompletionEvent } from '@/modules/molds'

@Injectable()
export class MoldWatchesRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(tx: Prisma.TransactionClient, data: Prisma.AgentMoldWatchUncheckedCreateInput) {
    return tx.agentMoldWatch.create({ data })
  }

  async lock(tx: Prisma.TransactionClient, id: string, userId: string) {
    await tx.$queryRaw`SELECT id FROM agent_mold_watches WHERE id = ${id} AND user_id = ${userId} FOR UPDATE`
    return tx.agentMoldWatch.findFirst({ where: { id, userId } })
  }

  list(userId: string, query: PaginationDto, now: Date, status?: AgentMoldWatchStatus | 'expired') {
    const where: Prisma.AgentMoldWatchWhereInput = {
      userId, mold: { delFlag: 0 }, status: status === 'expired' ? 'pending' : status,
      expiresAt: status === 'expired' ? { lte: now } : status === 'pending' ? { gt: now } : undefined,
    }
    return this.prisma.$transaction([
      this.prisma.agentMoldWatch.findMany({ where, ...pagination(query), orderBy: [{ createdAt: 'desc' }, { id: 'asc' }] }),
      this.prisma.agentMoldWatch.count({ where }),
    ], { isolationLevel: 'RepeatableRead' })
  }

  candidates(tx: Prisma.TransactionClient, event: StageCompletionEvent, now: Date, take: number) {
    return tx.agentMoldWatch.findMany({
      where: {
        moldId: event.moldId, stageCode: event.stageCode, status: 'pending',
        stageVersion: { lt: event.stageVersion }, expiresAt: { gt: now },
        id: event.lastWatchId ? { gt: event.lastWatchId } : undefined,
      },
      take, orderBy: { id: 'asc' }, select: { id: true, userId: true },
    })
  }

  cancel(tx: Prisma.TransactionClient, id: string) {
    return tx.agentMoldWatch.update({ where: { id }, data: { status: 'cancelled' } })
  }

  async deliver(tx: Prisma.TransactionClient, watchId: string, event: StageCompletionEvent) {
    await tx.agentMoldWatch.update({
      where: { id: watchId }, data: { status: 'matched', matchedAt: event.occurredAt },
    })
  }
}
