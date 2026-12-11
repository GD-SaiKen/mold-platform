import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { PrismaService } from '@/common/prisma/prisma.service'
import { businessDate } from '@/common/time/business-date'
import { dateString, dateValue } from '@/common/time/date-field'
import type { Prisma, RepairOrder } from '@/generated/prisma/client'
import { AuditService } from '@/modules/audit/audit.service'
import type { CurrentUserVo } from '@/modules/auth/vo/current-user.vo'
import { UsersService } from '@/modules/users/users.service'
import type { CreateRepairDto, CreateUnidentifiedRepairDto, PatchRepairDto, RepairQueryDto } from './dto/repairs.dto'
import { RepairsRepository, type RepairRecord } from './persistence/repairs.repository'
import { repairCapabilities } from './repair-permissions'
import { repairDetail, repairSummary } from './repair-projection'
import { isRepairOpen, repairAccountFields, repairDateFields, repairFields, repairTextFields } from './repair-status'
import { requireRepairSubject, validateRepairNodes } from './repair-validation'
import { isRepairOverdue } from './repair-sla'

const names = { reporterId: 'reporterName', repairerId: 'repairerName', confirmerId: 'confirmerName' } as const

@Injectable()
export class RepairsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: RepairsRepository,
    private readonly users: UsersService,
    private readonly audit: AuditService,
  ) {}

  async list(actor: CurrentUserVo, query: RepairQueryDto) {
    if (query.from && query.to && query.from > query.to) throw new BadRequestException('开始日期不得晚于结束日期')
    const today = businessDate(new Date())
    const rows = (await this.repository.list(query)).filter((row) => {
      const capabilities = repairCapabilities(actor, row)
      if (query.status && capabilities.status !== query.status) return false
      if (query.statuses && !query.statuses.includes(capabilities.status)) return false
      if (query.scope === 'open') return isRepairOpen(row)
      if (query.scope === 'overdue') return isRepairOverdue(row, today)
      if (query.scope === 'mine') return capabilities.canClaim || capabilities.canRework ||
        (isRepairOpen(row) && capabilities.writableFields.length > 0)
      return true
    }).sort((a, b) =>
      Number(a.result === 'OK') - Number(b.result === 'OK') ||
      Number(b.priority === '特急') - Number(a.priority === '特急') ||
      (dateString(b.openDate) ?? '').localeCompare(dateString(a.openDate) ?? '') ||
      (a.orderSequence > b.orderSequence ? -1 : 1))
    const start = (query.page - 1) * query.pageSize
    return { list: rows.slice(start, start + query.pageSize).map((row) => repairSummary(row, actor, today)),
      total: rows.length, page: query.page, pageSize: query.pageSize }
  }

  async get(actor: CurrentUserVo, id: string) {
    const row = await this.repository.find(id)
    if (!row) throw new NotFoundException('维修单不存在')
    return { ...repairDetail(row, actor), history: await this.repository.history(id) }
  }

  async create(actor: CurrentUserVo, input: CreateRepairDto) {
    if (!input.moldNo.trim()) throw new BadRequestException('实际模号必填')
    if ((input.repairerId || input.confirmerId !== undefined) && !actor.permissions.admin && !actor.permissions.repairLeader) {
      throw new ForbiddenException('没有派单权限')
    }
    return this.createOrder(actor, input, { moldNo: input.moldNo.trim(), confirmerId: input.confirmerId === undefined ? actor.id : input.confirmerId })
  }

  createUnidentified(actor: CurrentUserVo, input: CreateUnidentifiedRepairDto) {
    return this.createOrder(actor, input, { moldNo: null, confirmerId: null })
  }

  private async createOrder(actor: CurrentUserVo, input: CreateUnidentifiedRepairDto,
    { moldNo, confirmerId }: { moldNo: string | null; confirmerId: string | null }) {
    const { partNo = '', partName = '', defect = '', reqDate, repairerId, remark, abnormalType, priority } = input
    requireRepairSubject(partNo, partName, defect)
    const today = businessDate(new Date())
    return this.prisma.$transaction(async (tx) => {
      if (moldNo === null && repairerId && !(await this.users.getActiveActor(repairerId, tx))?.permissions.repairTeam) {
        throw new BadRequestException('请选择有效的模房维修人员')
      }
      const accounts = await this.accountNames(tx, { repairerId: repairerId ?? null, confirmerId })
      const no = await this.repository.nextNumber(tx, today)
      const row = await tx.repairOrder.create({
        data: {
          priority, abnormalType, remark: remark?.trim(), ...accounts, no,
          moldNo: moldNo ?? no, partNo: partNo.trim(), partName: partName.trim(), defect: defect.trim(),
          openDate: dateValue(today), reqDate: dateValue(reqDate ?? null),
          reporterId: actor.id, reporterName: actor.displayName, createBy: actor.id, updateBy: actor.id,
        },
      })
      await this.record(tx, actor, row.id, 'create', { no: row.no, moldNo: row.moldNo })
      return { ...repairDetail({ ...row, original: null, rework: null }, actor), history: await this.history(tx, row.id) }
    })
  }

  async update(actor: CurrentUserVo, id: string, input: PatchRepairDto) {
    const fields = repairFields.filter((field) => input[field] !== undefined)
    if (!fields.length) throw new BadRequestException('请输入要修改的内容')
    return this.prisma.$transaction(async (tx) => {
      const row = await this.forWrite(tx, id, input.version)
      const capabilities = repairCapabilities(actor, row)
      if (fields.some((field) => !capabilities.writableFields.includes(field))) {
        throw new ForbiddenException('包含无权填报的维修字段')
      }
      if (row.rework && input.result !== undefined && input.result !== 'NG') {
        throw new ConflictException('有关联返修单的原单须保留 NG 判定')
      }
      const values: Partial<RepairOrder> = {}
      for (const field of repairDateFields) if (input[field] !== undefined) values[field] = dateValue(input[field])
      for (const field of repairTextFields) if (input[field] !== undefined) values[field] = input[field].trim()
      if (input.result !== undefined) values.result = input.result
      Object.assign(values, await this.accountNames(tx, input))
      const next = { ...row, ...values }
      if (fields.some((field) => field === 'partNo' || field === 'partName' || field === 'defect')) {
        requireRepairSubject(next.partNo, next.partName, next.defect)
      }
      validateRepairNodes(next, fields)
      await tx.repairOrder.update({ where: { id }, data: { ...values, version: { increment: 1 }, updateBy: actor.id } })
      const changes: Prisma.InputJsonObject = Object.fromEntries(fields.map((field) => {
        const before = row[field]
        const after = next[field]
        return [field, { from: before instanceof Date ? dateString(before) : before,
          to: after instanceof Date ? dateString(after) : after }]
      }))
      await this.record(tx, actor, id, 'update', changes)
      return { id, updated: true } as const
    })
  }

  async claim(actor: CurrentUserVo, id: string, version: number) {
    const { admin, repairLeader, repairTeam } = actor.permissions
    if (!admin && !repairLeader && !repairTeam) throw new ForbiddenException('没有接单权限')
    return this.prisma.$transaction(async (tx) => {
      const row = await this.forWrite(tx, id, version)
      if (!repairCapabilities(actor, row).canClaim) throw new ConflictException('维修单已经接单或进入后续节点')
      await tx.repairOrder.update({ where: { id }, data: {
        repairerId: actor.id, repairerName: actor.displayName, version: { increment: 1 }, updateBy: actor.id,
      } })
      await this.record(tx, actor, id, 'claim', { repairerId: { from: null, to: actor.id } })
      return { id, updated: true } as const
    })
  }

  async rework(actor: CurrentUserVo, id: string, version: number) {
    return this.prisma.$transaction(async (tx) => {
      const original = await this.forWrite(tx, id, version)
      if (!actor.permissions.admin && !actor.permissions.repairLeader && original.repairerId !== actor.id) {
        throw new ForbiddenException('没有发起返修权限')
      }
      if (!repairCapabilities(actor, original).canRework) throw new ConflictException('维修单尚未判定 NG 或已发起返修')
      const today = businessDate(new Date())
      const { moldNo, partNo, partName, defect, abnormalType, priority, reporterId, reporterName, confirmerId, confirmerName } = original
      const row = await tx.repairOrder.create({ data: {
        moldNo, partNo, partName, defect, abnormalType, priority, reporterId, reporterName, confirmerId, confirmerName,
        no: await this.repository.nextNumber(tx, today), originalId: id, openDate: dateValue(today),
        createBy: actor.id, updateBy: actor.id,
      } })
      await tx.repairOrder.update({ where: { id }, data: { version: { increment: 1 }, updateBy: actor.id } })
      await this.record(tx, actor, id, 'rework', { reworkId: { from: null, to: row.id }, reworkNo: row.no })
      return { ...repairDetail({ ...row, original, rework: null }, actor), history: [] }
    })
  }

  async remove(actor: CurrentUserVo, id: string, version: number) {
    if (!actor.permissions.admin) throw new ForbiddenException('仅管理员可删除维修单')
    return this.prisma.$transaction(async (tx) => {
      const row = await this.forWrite(tx, id, version)
      if (row.original || row.rework) throw new ConflictException('维修单有关联返修记录，须先处理关联')
      await tx.repairOrder.update({ where: { id }, data: { delFlag: 1, version: { increment: 1 }, updateBy: actor.id } })
      await this.record(tx, actor, id, 'delete', { delFlag: { from: 0, to: 1 } })
      return { id, deleted: true } as const
    })
  }

  private async forWrite(tx: Prisma.TransactionClient, id: string, version: number): Promise<RepairRecord> {
    if (!await this.repository.lock(tx, id)) throw new NotFoundException('维修单不存在')
    const row = await this.repository.find(id, tx)
    if (!row) throw new NotFoundException('维修单不存在')
    if (row.version !== version) throw new ConflictException('维修单已更新，请刷新后重试')
    return row
  }

  private async accountNames(tx: Prisma.TransactionClient, updates: Partial<Pick<RepairOrder, keyof typeof names>>) {
    const ids = repairAccountFields.flatMap((field) => updates[field] ? [updates[field]] : [])
    await this.users.requireEnabled(tx, ids)
    const accounts = ids.length ? await tx.user.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true } }) : []
    const values: Partial<RepairOrder> = {}
    for (const field of repairAccountFields) {
      const id = updates[field]
      if (id === undefined) continue
      values[field] = id
      values[names[field]] = accounts.find((item) => item.id === id)?.displayName ?? ''
    }
    return values
  }

  private history(tx: Prisma.TransactionClient, entityId: string) {
    return tx.auditLog.findMany({ where: { entity: 'repair', entityId },
      select: { id: true, action: true, actorName: true, at: true, changes: true } })
  }

  private record(tx: Prisma.TransactionClient, actor: CurrentUserVo, entityId: string, action: string, changes: Prisma.InputJsonObject) {
    return this.audit.append(tx, { entity: 'repair', entityId, action, actorId: actor.id, actorName: actor.displayName, changes })
  }
}
