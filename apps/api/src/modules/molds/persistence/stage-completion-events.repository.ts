import { Injectable } from '@nestjs/common'
import type { Prisma, MoldStageCompletionEvent } from '@/generated/prisma/client'

export type StageCompletionEvent = MoldStageCompletionEvent

@Injectable()
export class StageCompletionEventsRepository {
  record(tx: Prisma.TransactionClient, data: Prisma.MoldStageCompletionEventUncheckedCreateInput) {
    return tx.moldStageCompletionEvent.create({ data })
  }

  async next(tx: Prisma.TransactionClient) {
    const [lock] = await tx.$queryRaw<Array<{ granted: boolean }>>`SELECT pg_try_advisory_xact_lock(80311556) AS granted`
    if (!lock.granted) return null
    return tx.moldStageCompletionEvent.findFirst({
      where: { processedAt: null }, orderBy: [{ occurredAt: 'asc' }, { stageVersion: 'asc' }, { id: 'asc' }],
    })
  }

  async advance(tx: Prisma.TransactionClient, id: string, lastWatchId: string | null) {
    await tx.moldStageCompletionEvent.update({
      where: { id }, data: { lastWatchId, processedAt: lastWatchId === null ? new Date() : null },
    })
  }
}
