import {
  BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException,
} from '@nestjs/common'
import { PrismaService } from '@/common/prisma/prisma.service'
import { businessDate } from '@/common/time/business-date'
import { dateString, dateValue } from '@/common/time/date-field'
import { AuditService } from '@/modules/audit/audit.service'
import type { CurrentUserVo } from '@/modules/auth/vo/current-user.vo'
import { UsersService } from '@/modules/users/users.service'
import { Prisma } from '@/generated/prisma/client'
import type { CreateMoldDto, MoldQueryDto, PatchMoldDto, PatchStageDto } from './dto/molds.dto'
import { moldDetail, moldSummary } from './mold-projection'
import { StageCompletionEventsRepository } from './persistence/stage-completion-events.repository'
import { MoldsRepository } from './persistence/molds.repository'
import { stageDefinitions, stageFields } from './stage-definitions'
import { writableStageFields } from './stage-permissions'

@Injectable()
export class MoldsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: MoldsRepository,
    private readonly users: UsersService,
    private readonly audit: AuditService,
    private readonly completionEvents: StageCompletionEventsRepository,
  ) {}

  async list(actor: CurrentUserVo, query: MoldQueryDto, today = businessDate(new Date())) {
    const [rows, total] = await this.repository.list(query, actor.id)
    return { list: rows.map((mold) => moldSummary(mold, today)), total, page: query.page, pageSize: query.pageSize }
  }

  async board(actor: CurrentUserVo, query: MoldQueryDto, today = businessDate(new Date())) {
    const [rows, total] = await this.repository.list(query, actor.id, true)
    return { list: rows.map((mold) => moldDetail(mold, actor, today)), total, page: query.page, pageSize: query.pageSize }
  }

  async get(actor: CurrentUserVo, id: string, today = businessDate(new Date())) {
    const row = await this.repository.find(id)
    if (!row) throw new NotFoundException('模具不存在')
    return moldDetail(row, actor, today)
  }

  async findByCode(actor: CurrentUserVo, code: string, today = businessDate(new Date()), mine = false) {
    const row = await this.repository.findByCode(code.trim(), mine ? actor.id : undefined)
    return row ? moldDetail(row, actor, today) : null
  }

  async create(actor: CurrentUserVo, input: CreateMoldDto) {
    if (!actor.permissions.admin && !actor.permissions.canCreateMolds) throw new ForbiddenException('没有新建模具权限')
    const { assignments, ...fields } = input
    const code = fields.code.trim()
    const species = fields.species.trim()
    if (!code || !species) throw new BadRequestException('模具编码和机种必填')
    const row = await this.prisma.$transaction(async (tx) => {
      await this.validateAssignments(tx, assignments ?? [])
      const mold = await tx.mold.create({
        data: {
          ...fields, code, species, createBy: actor.id, updateBy: actor.id,
          stages: { createMany: { data: stageDefinitions } },
          assignments: { createMany: { data: assignments ?? [] } },
        },
      })
      await this.record(tx, actor, 'mold', mold.id, 'create', { code, species })
      return this.repository.find(mold.id, tx)
    })
    if (!row) throw new NotFoundException('模具不存在')
    return moldDetail(row, actor, businessDate(new Date()))
  }

  async update(actor: CurrentUserVo, id: string, input: PatchMoldDto) {
    this.requireAdmin(actor)
    const { version, assignments, ...fields } = input
    const changes: Record<string, Prisma.InputJsonValue> = {}
    const values = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined))
    if ('species' in values && !String(values.species).trim()) throw new BadRequestException('机种必填')
    if (!Object.keys(values).length && !assignments?.length) throw new BadRequestException('请输入要修改的内容')
    await this.prisma.$transaction(async (tx) => {
      const row = await this.getForWrite(tx, id, version)
      for (const [field, value] of Object.entries(values)) {
        changes[field] = { from: row[field as keyof typeof fields] ?? null, to: value }
      }
      await this.validateAssignments(tx, assignments ?? [])
      const assignmentsChanged: Record<string, { from: string | null; to: string | null }> = {}
      for (const assignment of assignments ?? []) {
        const previous = row.assignments.find((item) => item.role === assignment.role)
        await tx.moldAssignment.upsert({
          where: { moldId_role: { moldId: id, role: assignment.role } },
          create: { moldId: id, ...assignment },
          update: { userId: assignment.userId, displayName: '' },
        })
        assignmentsChanged[assignment.role] = { from: previous?.userId ?? null, to: assignment.userId }
      }
      if (assignments?.length) changes.assignments = assignmentsChanged
      await tx.mold.update({ where: { id }, data: { ...values, version: { increment: 1 }, updateBy: actor.id } })
      await this.record(tx, actor, 'mold', id, 'update', changes)
    })
    return { id, updated: true } as const
  }

  async remove(actor: CurrentUserVo, id: string, version: number) {
    this.requireAdmin(actor)
    await this.prisma.$transaction(async (tx) => {
      await this.getForWrite(tx, id, version)
      await tx.mold.update({ where: { id }, data: { delFlag: 1, version: { increment: 1 }, updateBy: actor.id } })
      await this.record(tx, actor, 'mold', id, 'delete', { delFlag: { from: 0, to: 1 } })
    })
    return { id, deleted: true } as const
  }

  async updateStage(actor: CurrentUserVo, moldId: string, stageCode: string, input: PatchStageDto) {
    return this.prisma.$transaction((tx) => this.updateStageInTransaction(tx, actor, moldId, stageCode, input))
  }

  async updateStageInTransaction(
    tx: Prisma.TransactionClient, actor: CurrentUserVo, moldId: string, stageCode: string,
    input: PatchStageDto, context?: { proposalId: string },
  ) {
    const fields = stageFields.filter((field) => input[field] !== undefined)
    if (!fields.length) throw new BadRequestException('请输入要填报的工序字段')
    if (!await this.repository.lockActiveMold(tx, moldId)) throw new NotFoundException('模具不存在')
    const stage = await tx.moldStage.findUnique({ where: { moldId_code: { moldId, code: stageCode } } })
    if (!stage) throw new NotFoundException('工序不存在')
    const allowed = writableStageFields(actor.permissions, stage)
    if (fields.some((field) => !allowed.includes(field))) throw new ForbiddenException('包含无权填报的工序字段')
    if (input.version !== stage.version) throw new ConflictException('工序已修改，请刷新后重试')
    const data: Prisma.MoldStageUncheckedUpdateInput = {}
    const changes: Record<string, Prisma.InputJsonValue> = {}
    for (const field of fields) {
      if (field === 'progress') {
        changes.progress = { from: stage.progress, to: input.progress! }
        data.progress = input.progress
      } else {
        changes[field] = { from: dateString(stage[field]), to: input[field]! }
        data[field] = dateValue(input[field]!)
      }
    }
    if (stage.legacyDateInfo && typeof stage.legacyDateInfo === 'object' && !Array.isArray(stage.legacyDateInfo)) {
      const remaining = Object.fromEntries(Object.entries(stage.legacyDateInfo)
        .filter(([field]) => !fields.some((updated) => updated === field)))
      data.legacyDateInfo = Object.keys(remaining).length ? remaining as Prisma.InputJsonObject : Prisma.DbNull
    }
    const now = new Date()
    await tx.moldStage.update({ where: { id: stage.id }, data: {
      ...data, version: { increment: 1 }, updateBy: actor.id, updatedByName: actor.displayName, reportedAt: now,
    } })
    if (!stage.completeDate && input.completeDate) {
      await this.completionEvents.record(tx, {
        moldId, stageCode, stageVersion: stage.version + 1, completeDate: input.completeDate, occurredAt: now,
      })
    }
    if (context) changes.proposalId = context.proposalId
    await this.record(tx, actor, 'moldStage', stage.id, 'update', changes)
    return { id: stage.id, updated: true } as const
  }

  lockMoldForWatch(tx: Prisma.TransactionClient, moldId: string) {
    return this.repository.lockActiveMold(tx, moldId)
  }

  async getStageForWatch(tx: Prisma.TransactionClient, moldId: string, stageCode: string) {
    if (!await this.lockMoldForWatch(tx, moldId)) throw new NotFoundException('模具不存在')
    const stage = await tx.moldStage.findUnique({
      where: { moldId_code: { moldId, code: stageCode } },
      select: { name: true, version: true, completeDate: true },
    })
    if (!stage) throw new NotFoundException('工序不存在')
    return { ...stage, completeDate: dateString(stage.completeDate) }
  }

  nextStageCompletionEvent(tx: Prisma.TransactionClient) {
    return this.completionEvents.next(tx)
  }

  advanceStageCompletionEvent(tx: Prisma.TransactionClient, eventId: string, lastWatchId: string | null) {
    return this.completionEvents.advance(tx, eventId, lastWatchId)
  }

  private async getForWrite(tx: Prisma.TransactionClient, id: string, version: number) {
    if (!await this.repository.lockActiveMold(tx, id)) throw new NotFoundException('模具不存在')
    const row = await this.repository.find(id, tx)
    if (!row) throw new NotFoundException('模具不存在')
    if (row.version !== version) throw new ConflictException('模具资料已修改，请刷新后重试')
    return row
  }

  private async validateAssignments(tx: Prisma.TransactionClient, assignments: NonNullable<CreateMoldDto['assignments']>) {
    if (new Set(assignments.map((assignment) => assignment.role)).size !== assignments.length) {
      throw new BadRequestException('同一岗位只可分配一位主责任人')
    }
    await this.users.requireEnabled(tx, assignments.flatMap(({ userId }) => userId ? [userId] : []))
  }

  private record(tx: Prisma.TransactionClient, actor: CurrentUserVo, entity: string,
    entityId: string, action: string, changes: Prisma.InputJsonObject) {
    return this.audit.append(tx, {
      entity, entityId, action, actorId: actor.id, actorName: actor.displayName, changes,
    })
  }

  private requireAdmin(actor: CurrentUserVo) {
    if (!actor.permissions.admin) throw new ForbiddenException('仅管理员可执行此操作')
  }
}
