import {
  ConflictException, ForbiddenException, Injectable, NotFoundException,
} from '@nestjs/common'
import { PrismaService } from '@/common/prisma/prisma.service'
import type { AgentWriteProposal } from '@/generated/prisma/client'
import type { CurrentUserVo } from '@/modules/auth/vo/current-user.vo'
import { MoldsService, stageFields } from '@/modules/molds'
import { UsersService } from '@/modules/users/users.service'
import { McpOAuthService } from '../mcp/mcp-oauth.service'
import { findMold, moldUrl, resolveStageCode, type MoldTarget } from '../mcp/mold-target'
import type { WriteDecision } from './dto/confirm-write-proposal.dto'
import { WriteProposalsRepository } from './persistence/write-proposals.repository'
import { proposalChanges, proposalResult, type StageChanges, type WriteProposalView } from './vo/write-proposal.vo'

interface PrepareStageUpdate {
  target: MoldTarget
  stageCode: string
  changes: StageChanges
}

@Injectable()
export class WriteProposalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly molds: MoldsService,
    private readonly users: UsersService,
    private readonly repository: WriteProposalsRepository,
    private readonly oauth: McpOAuthService,
  ) {}

  async prepare(actor: CurrentUserVo, input: PrepareStageUpdate): Promise<WriteProposalView> {
    const mold = await findMold(this.molds, actor, input.target)
    const stageCode = resolveStageCode(input.stageCode)
    const stage = mold.stages.find(({ code }) => code === stageCode)
    if (!stage) throw new NotFoundException('工序不存在')
    const fields = stageFields.filter((field) => input.changes[field] !== undefined)
    if (fields.some((field) => !stage.writableFields.includes(field))) {
      throw new ForbiddenException('包含无权填报的工序字段')
    }
    const currentValues = Object.fromEntries(fields.map((field) => [field, stage[field]]))
    const changes = Object.fromEntries(fields
      .filter((field) => stage[field] !== input.changes[field])
      .map((field) => [field, { from: stage[field], to: input.changes[field]! }]))
    if (!Object.keys(changes).length) {
      return { status: 'no_change', moldId: mold.id, moldCode: mold.code, stageCode: stage.code,
        stageName: stage.name, currentValues, reason: fields.length ? '字段值与当前相同' : '请提供要修改的字段' }
    }
    const row = await this.repository.create({
      ownerId: actor.id, moldId: mold.id, moldCode: mold.code, stageCode: stage.code, stageName: stage.name,
      stageVersion: stage.version, changes, expiresAt: new Date(Date.now() + 30 * 60_000),
    })
    return this.view(row)
  }

  async get(actor: CurrentUserVo, id: string): Promise<WriteProposalView> {
    const row = await this.repository.find(id, actor.id)
    if (!row) throw new NotFoundException('草稿不存在')
    return this.view(row)
  }

  async decide(actor: CurrentUserVo, id: string, decision: WriteDecision): Promise<WriteProposalView> {
    const outcome = await this.prisma.$transaction(async (tx) => {
      const row = await this.repository.lock(tx, id, actor.id)
      if (!row) throw new NotFoundException('草稿不存在')
      const current = await this.users.getActiveActor(actor.id, tx)
      if (!current || current.mustChangePassword) throw new ForbiddenException('账号当前无法办理草稿')
      if ((row.status === 'applied' && decision === 'confirm') || (row.status === 'rejected' && decision === 'reject')) {
        return { row }
      }
      if (row.status !== 'pending') throw new ConflictException(row.reason ?? '草稿已处理')
      const now = new Date()
      if (row.expiresAt <= now) {
        const error = new ConflictException('草稿已过期，请重新生成')
        return { row: await this.repository.update(tx, id, { status: 'expired', decidedAt: now, reason: error.message }), error }
      }
      if (decision === 'reject') return { row: await this.repository.update(tx, id, { status: 'rejected', decidedAt: now }) }

      const saved = proposalChanges.parse(row.changes)
      let result: { id: string; updated: true }
      try {
        result = await this.molds.updateStageInTransaction(tx, current, row.moldId, row.stageCode, {
          version: row.stageVersion, planDate: saved.planDate?.to, startDate: saved.startDate?.to,
          completeDate: saved.completeDate?.to, progress: saved.progress?.to,
        }, { proposalId: id })
      } catch (error) {
        if (!(error instanceof ConflictException || error instanceof ForbiddenException || error instanceof NotFoundException)) throw error
        return { row: await this.repository.update(tx, id, {
          status: 'invalidated', decidedAt: now, reason: error.message,
        }), error }
      }
      return { row: await this.repository.update(tx, id, { status: 'applied', decidedAt: now, result }) }
    })
    if (outcome.error) throw outcome.error
    return this.view(outcome.row)
  }

  private view(row: AgentWriteProposal): WriteProposalView {
    const expired = row.status === 'pending' && row.expiresAt.getTime() <= Date.now()
    const origin = this.oauth.origin
    return {
      id: row.id, moldId: row.moldId, moldCode: row.moldCode, stageCode: row.stageCode, stageName: row.stageName,
      moldUrl: origin ? moldUrl(origin, row.moldId) : undefined,
      status: expired ? 'expired' : row.status, expiresAt: row.expiresAt.toISOString(),
      confirmationUrl: origin ? origin + '/agent/write-proposals/' + row.id : undefined,
      changes: proposalChanges.parse(row.changes), result: row.result ? proposalResult.parse(row.result) : undefined,
      reason: expired ? '草稿已过期，请重新生成' : row.reason ?? undefined,
    }
  }
}
