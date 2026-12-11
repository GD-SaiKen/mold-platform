import { ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import type { PaginationDto } from '@/common/http/pagination.dto'
import { PrismaService } from '@/common/prisma/prisma.service'
import type { AgentMoldWatch, AgentMoldWatchStatus } from '@/generated/prisma/client'
import type { CurrentUserVo } from '@/modules/auth/vo/current-user.vo'
import { MoldsService } from '@/modules/molds'
import { McpOAuthService } from '../mcp/mcp-oauth.service'
import { findMold, moldUrl, resolveStageCode, type MoldTarget } from '../mcp/mold-target'
import { MoldWatchesRepository } from './persistence/mold-watches.repository'

export const watchStatuses = ['pending', 'matched', 'cancelled', 'expired'] as const
const day = 24 * 60 * 60 * 1000

@Injectable()
export class MoldWatchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly molds: MoldsService,
    private readonly repository: MoldWatchesRepository,
    private readonly oauth: McpOAuthService,
  ) {}

  async create(actor: CurrentUserVo, target: MoldTarget, stageInput: string, days = 7) {
    const mold = await findMold(this.molds, actor, target)
    const stageCode = resolveStageCode(stageInput)
    return this.prisma.$transaction(async (tx) => {
      const stage = await this.molds.getStageForWatch(tx, mold.id, stageCode)
      const now = new Date()
      if (stage.completeDate !== null) {
        return { status: 'already_completed' as const, moldId: mold.id, moldCode: mold.code,
          stageCode, stageName: stage.name, completeDate: stage.completeDate, asOf: now.toISOString(),
          moldUrl: moldUrl(this.oauth.origin ?? '', mold.id) }
      }
      const row = await this.repository.create(tx, {
        userId: actor.id, moldId: mold.id, moldCode: mold.code, stageCode, stageName: stage.name,
        stageVersion: stage.version, expiresAt: new Date(now.getTime() + days * day),
      })
      return this.view(row, now)
    })
  }

  async list(actor: CurrentUserVo, query: PaginationDto, status?: AgentMoldWatchStatus | 'expired') {
    const now = new Date()
    const [rows, total] = await this.repository.list(actor.id, query, now, status)
    return { list: rows.map((row) => this.view(row, now)), total, ...query }
  }

  async cancel(actor: CurrentUserVo, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.repository.lock(tx, id, actor.id)
      if (!row) throw new NotFoundException('订阅不存在')
      const now = new Date()
      if (row.status === 'cancelled') return this.view(row, now)
      if (row.status !== 'pending' || row.expiresAt <= now) throw new ConflictException('订阅已结束')
      return this.view(await this.repository.cancel(tx, id), now)
    })
  }

  private view(row: AgentMoldWatch, now: Date) {
    return {
      id: row.id, moldId: row.moldId, moldCode: row.moldCode, stageCode: row.stageCode, stageName: row.stageName,
      moldUrl: moldUrl(this.oauth.origin ?? '', row.moldId), expiresAt: row.expiresAt.toISOString(),
      status: row.status === 'pending' && row.expiresAt <= now ? 'expired' as const : row.status,
      createdAt: row.createdAt.toISOString(), matchedAt: row.matchedAt?.toISOString() ?? null,
    }
  }
}
