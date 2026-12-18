/** 维护工单唯一写入口：在调用方持有维护事务锁时按单校验与 CAS。 */
import { randomUUID } from 'node:crypto'
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common'
import { Prisma } from '@/generated/prisma/client'
import type { MaintenanceAccess } from './maintenance-access.service'
import { maintenanceSites } from './maintenance-identity.service'
import { maintenanceDateFields, maintenanceFields, policyFor } from './domain/maintenance-policy'
import { statusOf } from './domain/maintenance-status'
import type { MaintenanceRow } from './maintenance-snapshot'
import { MaintenanceOrderRepository } from './persistence/maintenance-order.repository'

export type OrderCommand = { kind: 'create' | 'update' | 'delete' | 'claim' | 'urge' | 'accept'; id?: string; body: Record<string, unknown>; requireVersion?: boolean }
export type OrderResult = { id: string; version: number; operation: OrderCommand['kind']; repair: MaintenanceRow; changed: string[]; ok?: boolean }
const people = ['reporter', 'repairer', 'confirmer'] as const
const dates = maintenanceDateFields as readonly string[]
const fields = maintenanceFields as readonly string[]
const str = (v: unknown) => typeof v === 'string' ? v.trim() : ''
function invalid(message: string): never { throw new BadRequestException(message) }
function validDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && value.slice(0, 4) !== '0000'
    && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
}

@Injectable()
export class MaintenanceCommandService {
  constructor(private readonly orders: MaintenanceOrderRepository) {}
  async execute(tx: Prisma.TransactionClient, access: MaintenanceAccess, command: OrderCommand): Promise<OrderResult> {
    const { kind, body } = command
    if (kind !== 'create' && (!command.id || !/^[\w-]+$/.test(command.id))) throw new NotFoundException('修模单不存在')
    if (!body || typeof body !== 'object' || Array.isArray(body)) invalid('请求体须是JSON对象')
    if (body.site !== undefined && (typeof body.site !== 'string' || body.site !== access.site)) invalid('厂区参数无效')
    const version = body.version
    if ((command.requireVersion && kind !== 'create' || version !== undefined) && (!Number.isSafeInteger(version) || Number(version) < 1)) invalid('须提供有效工单版本')
    const stored = kind === 'create' ? null : await this.orders.find(tx, command.id, access.site)
    const previous = stored ? stored.payload as MaintenanceRow : null
    if (kind !== 'create' && (!stored || !previous || (str(previous.site) || '注塑') !== access.site)) throw new NotFoundException('修模单不存在')
    if (stored && version !== undefined && version !== stored.version) throw new ConflictException('工单已被修改，请刷新后重试')
    const row: MaintenanceRow = previous ? structuredClone(previous) : {
      id: 'r_' + randomUUID(), site: access.site, openDate: access.today, priority: '普通', source: 'web',
      reporter: access.personnel.name, reporterId: access.personnel.id, dept: access.personnel.dept || '',
      createdAt: access.today, log: [],
    }
    const allowed = policyFor(access, row).fields
    const changed: string[] = []
    // DTO optional class fields may be emitted as own undefined properties.
    // Undefined is absence; explicit null remains a deliberate clearing command.
    const patch: Record<string, unknown> = Object.fromEntries(Object.entries(body).filter(([, value]) => value !== undefined))
    delete patch.site; delete patch.version
    if (kind === 'create' && !access.permissions.report) throw new ForbiddenException('开单权归制工')
    if (kind === 'delete' && !access.permissions.admin) throw new ForbiddenException('仅管理员可删除')
    if (kind === 'claim') {
      if (Object.keys(patch).length) invalid('接单请求包含不支持字段')
      if (!access.permissions.repair) throw new ForbiddenException('接单权归模房')
      if (row.repairer || ['已结案', '待返修'].includes(statusOf(row))) invalid('该单已接单或已结束')
      patch.repairerId = access.personnel.id
    }
    if (kind === 'urge' || kind === 'accept') {
      const mine = row.reporterId === access.personnel.id || (!!access.personnel.dept && row.dept === access.personnel.dept) || access.permissions.manage
      if (!mine) throw new ForbiddenException('只有报修人或报修部门可以操作')
      const closed = ['已结案', '待返修'].includes(statusOf(row))
      if (kind === 'urge') {
        if (closed) invalid('该单已结束，无需催办')
        row.urgeCount = Number(row.urgeCount || 0) + 1; row.lastUrgeAt = new Date().toISOString()
      } else {
        if (!closed || row.acceptResult === '合格') invalid('该单尚未修完或已验收')
        if (!['合格', '不合格'].includes(str(patch.result))) invalid('验收结论无效')
        row.acceptResult = str(patch.result); row.acceptDate = patch.acceptDate === undefined ? access.today : str(patch.acceptDate)
        row.acceptRemark = str(patch.remark)
        if (row.acceptResult === '不合格') { row.result = 'NG'; if (patch.cause !== undefined) row.cause = str(patch.cause) }
      }
      const actionFields = kind === 'urge' ? [] : ['result', 'acceptDate', 'remark', 'cause']
      if (Object.keys(patch).some(k => !actionFields.includes(k))) invalid('请求包含不支持字段')
    } else if (kind === 'delete') {
      if (Object.keys(patch).length) invalid('删除请求包含不支持字段')
    } else {
      for (const [key, value] of Object.entries(patch)) {
        const person = people.find(p => key === p + 'Id')
        if (!fields.includes(key) && !person) invalid('请求包含不可写字段：' + key)
        const permissionKey = person || key
        if (kind === 'create' && person === 'reporter' && !access.permissions.admin && value !== access.personnel.id) throw new ForbiddenException('开单只能关联本人报修身份')
        if (kind === 'update' && !allowed.includes(permissionKey)) throw new ForbiddenException('无权修改字段：' + key)
        // 开单保留原版表单字段，不借创建绕过节点/判定权限。
        const createFields = ['no', 'moldNo', 'partNo', 'partName', 'abnormalType', 'priority', 'defect', 'openDate', 'reporter', 'dept', 'reqDate', 'remark']
        if (kind === 'create' && !access.permissions.admin && !createFields.includes(permissionKey)) throw new ForbiddenException('无权填写字段：' + key)
        if (value !== null && typeof value !== 'string' && !(key === 'queueNo' && typeof value === 'number')) invalid('字段类型无效：' + key)
        row[key] = value === null ? '' : String(value).trim()
        if (!person && people.includes(key as typeof people[number]) && patch[key + 'Id'] === undefined) row[key + 'Id'] = null
        changed.push(key)
      }
      for (const person of people) {
        const id = patch[person + 'Id']
        if (id === undefined) continue
        if (id === null || id === '') { row[person + 'Id'] = null; continue }
        const account = await tx.maintenanceAccount.findUnique({ where: { id: String(id) } })
        const payload = account?.payload as Record<string, unknown> | undefined
        if (!payload || payload.disabled || !maintenanceSites(payload).includes(access.site)) invalid('所选人员不存在或不属于厂区')
        row[person + 'Id'] = String(id); row[person] = str(payload.name)
      }
    }
    if (kind === 'create' && ![row.partNo, row.partName, row.defect].some(v => str(v))) invalid('请填写品号、品名或问题描述')
    for (const field of dates) if (row[field] && !validDate(String(row[field]))) invalid('日期无效：' + field)
    for (const [early, late] of [['openDate', 'firstReplyDate'], ['openDate', 'replyDate'], ['arriveDate', 'trialDate'], ['trialDate', 'confirmDate']]) {
      if (row[early] && row[late] && String(row[early]) > String(row[late])) invalid('节点日期顺序无效')
    }
    if (row.priority && !['普通', '特急'].includes(String(row.priority))) invalid('优先级无效')
    if (row.queueNo && !/^(?:[1-9]|[1-9]\d)$/.test(String(row.queueNo))) invalid('排序号应为1至99')
    if (row.abnormalType && !['生产异常', '末件报修', '模具改善', '投诉异常', '设变', '投诉报修'].includes(String(row.abnormalType))) invalid('异常分类无效')
    if (row.result && (!['OK', 'NG'].includes(String(row.result)) || !(row.trialDate || row.confirmDate))) invalid('判定结果或节点无效')
    if (row.acceptResult && !['合格', '不合格'].includes(String(row.acceptResult))) invalid('验收结论无效')
    if (row.no && (kind === 'create' || row.no !== previous?.no)) {
      const duplicate = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM maintenance_orders WHERE id <> ${row.id} AND COALESCE(NULLIF(payload->>'site',''),'注塑') = ${access.site} AND payload->>'no' = ${String(row.no)} LIMIT 1`
      if (duplicate.length) invalid('单号已存在')
    }
    row.status = statusOf(row); row.updatedAt = access.today; row.updatedBy = access.personnel.name
    row.version = stored ? stored.version + 1 : 1
    const log = Array.isArray(row.log) ? row.log : []
    const deltas = Object.keys(row).filter(key => key !== 'log' && JSON.stringify(row[key]) !== JSON.stringify(previous?.[key]))
      .map(field => ({ field, from: previous?.[field] ?? null, to: row[field] ?? null }))
    row.log = [...log, { at: new Date().toISOString(), by: access.personnel.name, actorId: access.personnel.id, action: kind, changes: deltas }]
    const text = (key: string) => str(row[key]) || null
    const data = {
      payload: row as Prisma.InputJsonObject, version: Number(row.version), site: access.site,
      no: text('no'), moldNo: text('moldNo'), openDate: text('openDate'), reqDate: text('reqDate'),
      firstReplyDate: text('firstReplyDate'), replyDate: text('replyDate'), arriveDate: text('arriveDate'),
      trialDate: text('trialDate'), confirmDate: text('confirmDate'), acceptDate: text('acceptDate'), urgentDate: text('urgentDate'),
      result: text('result'), reporterId: text('reporterId'), repairerId: text('repairerId'), confirmerId: text('confirmerId'),
      deletedAt: kind === 'delete' ? new Date() : null,
    }
    await this.orders.persist(tx, row.id, access.site, stored?.version ?? null, { id: row.id, ...data })
    return { id: row.id, version: Number(row.version), operation: kind, repair: row, changed, ...(kind === 'delete' ? { ok: true } : {}) }
  }
}
