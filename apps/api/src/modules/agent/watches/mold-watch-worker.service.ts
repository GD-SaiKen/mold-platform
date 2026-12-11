import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common'
import { PrismaService } from '@/common/prisma/prisma.service'
import { MoldsService } from '@/modules/molds'
import { UsersService } from '@/modules/users/users.service'
import { AgentNotificationsService } from '../notifications/agent-notifications.service'
import { MoldWatchesRepository } from './persistence/mold-watches.repository'

const watchesPerTransaction = 25
const transactionsPerRun = 25

@Injectable()
export class MoldWatchWorkerService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(MoldWatchWorkerService.name)
  private timer?: ReturnType<typeof setInterval>
  private active?: Promise<number>

  constructor(
    private readonly prisma: PrismaService,
    private readonly molds: MoldsService,
    private readonly users: UsersService,
    private readonly watches: MoldWatchesRepository,
    private readonly notifications: AgentNotificationsService,
  ) {}

  onApplicationBootstrap() {
    const delay = Number(process.env.MCP_WATCH_WORKER_INTERVAL_MS ?? 5000)
    if (!Number.isInteger(delay) || delay < 0 || delay > 2_147_483_647) throw new Error('无效的工序提醒调度间隔')
    if (delay === 0 || process.env.NODE_ENV === 'test') return
    this.timer = setInterval(() => {
      void this.processBatch().catch((error: unknown) => {
        this.logger.error('工序提醒处理失败，将自动重试：' + (error instanceof Error ? error.name : 'Unknown'))
      })
    }, delay).unref()
  }

  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer)
    await this.active?.catch(() => undefined)
  }

  processBatch(): Promise<number> {
    this.active ??= this.consumeBatch().finally(() => { this.active = undefined })
    return this.active
  }

  private async consumeBatch() {
    let count = 0
    while (count < transactionsPerRun && await this.consumeEventBatch()) count++
    return count
  }

  private consumeEventBatch() {
    return this.prisma.$transaction(async (tx) => {
      const event = await this.molds.nextStageCompletionEvent(tx)
      if (!event) return false
      let lastWatchId: string | null = null
      if (await this.molds.lockMoldForWatch(tx, event.moldId)) {
        const candidates = await this.watches.candidates(tx, event, new Date(), watchesPerTransaction)
        for (const candidate of candidates) {
          const watch = await this.watches.lock(tx, candidate.id, candidate.userId)
          if (!watch || watch.status !== 'pending' || watch.expiresAt <= new Date()) continue
          const user = await this.users.getActiveActor(watch.userId, tx)
          if (!user || user.mustChangePassword) continue
          await this.notifications.record(tx, watch, event)
          await this.watches.deliver(tx, watch.id, event)
        }
        if (candidates.length === watchesPerTransaction) lastWatchId = candidates[candidates.length - 1].id
      }
      await this.molds.advanceStageCompletionEvent(tx, event.id, lastWatchId)
      return true
    })
  }
}
