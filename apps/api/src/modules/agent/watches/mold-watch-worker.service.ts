import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common'
import { databaseError } from '@/common/prisma/database-error'
import { PrismaService } from '@/common/prisma/prisma.service'
import { MoldsService } from '@/modules/molds'
import { UsersService } from '@/modules/users/users.service'
import { AgentNotificationsService } from '../notifications/agent-notifications.service'
import { MoldWatchesRepository } from './persistence/mold-watches.repository'

// 每个订阅需要多次数据库往返。小批提交，降低高延迟连接上单批超时的风险。
const watchesPerTransaction = 10
const transactionsPerRun = 25

@Injectable()
export class MoldWatchWorkerService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(MoldWatchWorkerService.name)
  private timer?: ReturnType<typeof setTimeout>
  private active?: Promise<number>
  private stopped = false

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
    this.schedule(delay, delay, 0)
  }

  async onModuleDestroy() {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
    await this.active?.catch(() => undefined)
  }

  /** 前一批处理结束后再调度，数据库持续离线时退避。 */
  private schedule(delay: number, nextDelay: number, failures: number) {
    if (this.stopped) return
    this.timer = setTimeout(() => {
      const startedAt = performance.now()
      void this.processBatch().then(() => this.schedule(delay, delay, 0), (error: unknown) => {
        const classification = databaseError(error)
        const retry = classification.unavailable ? failures + 1 : 0
        const backoff = retry ? Math.max(delay, Math.min(30_000, 5_000 * 2 ** Math.min(retry - 1, 3))) : delay
        this.logger.error({
          message: '工序提醒处理失败，将自动重试', phase: classification.phase, errorCode: classification.code,
          elapsedMs: Math.round(performance.now() - startedAt), retry, nextDelayMs: backoff,
        })
        this.schedule(delay, backoff, retry)
      })
    }, nextDelay).unref()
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
