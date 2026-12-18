/**
 * @file 维护平台读用例
 * @description 将已鉴权的原版读取请求限定到同一快照
 * @author Codex
 * @date 2026-12-16
 */
import type { Prisma } from '@/generated/prisma/client'
import type { FindMaintenanceOrdersDto } from '@/modules/maintenance/dto/find-maintenance-orders.dto'
import type { MaintenanceOrderFiltersDto } from '@/modules/maintenance/dto/maintenance-ledger-query.dto'
import type {
  MaintenanceFilters, MaintenancePageQuery, MaintenanceQueryScope, MaintenanceTodoScope,
} from '@/modules/maintenance/persistence/maintenance-query.repository'
import type {
  MaintenanceLedgerSummaryVo, MaintenanceOrderDetailVo, MaintenanceOrderVo, MaintenancePageVo,
} from '@/modules/maintenance/vo/maintenance-page.vo'

import { Injectable, NotFoundException } from '@nestjs/common'
import { validateSync } from 'class-validator'
import { pagination as pageOffset } from '@/common/http/pagination.dto'
import { MaintenanceLedgerQueryDto } from '@/modules/maintenance/dto/maintenance-ledger-query.dto'
import { MaintenanceQueryRepository } from '@/modules/maintenance/persistence/maintenance-query.repository'

import { MaintenanceAccessService, type MaintenanceAccess } from './maintenance-access.service'
import { createMaintenanceRules, ledgerCsvLines } from './maintenance-read-rules'
import { MaintenanceRepository } from './maintenance.repository'
import type { MaintenanceRow } from './maintenance-snapshot'

const FILTER_FIELDS = [
  'scope', 'status', 'type', 'repairer', 'moldNo', 'q', 'from', 'to', 'dept', 'mine', 'accept', 'pri', 'missing', 'judge',
] as const

/** 兼容缺省与负偏移，明确拒绝不能安全表示的参数和负 limit。 */
function pagination(params: URLSearchParams) {
  function integer(key: string, fallback: number) {
    const raw = params.get(key)
    if (!raw) return fallback
    if (!/^-?\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) {
      throw Object.assign(new Error('分页参数无效'), { status: 400 })
    }
    return Number(raw)
  }

  const query = new MaintenanceLedgerQueryDto()
  query.limit = Math.min(integer('limit', 60) || 60, 300)
  query.offset = Math.max(0, integer('offset', 0))
  if (validateSync(query).length) throw Object.assign(new Error('分页参数无效'), { status: 400 })
  return query
}

function filters(params: URLSearchParams): MaintenanceFilters {
  return Object.fromEntries(FILTER_FIELDS.map((field) => [field, params.get(field) ?? undefined]))
}

function scope({ site, today, personnel }: MaintenanceAccess, query: MaintenanceOrderFiltersDto) {
  const department = personnel.dept ?? ''
  const ownDepartment = query.mine === 'dept' ? department.trim() && department : undefined
  return { site, today, reporter: personnel.name, ownDepartment }
}

function text(value: unknown) {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : ''
}

function orderView(row: MaintenanceRow, rules: ReturnType<typeof createMaintenanceRules>,
  personnel: MaintenanceAccess['personnel']): MaintenanceOrderVo {
  const { repairDept, status, sla, judge, perms, myRole } = rules.repairView(personnel, row)
  return {
    id: row.id, version: Number(row.version) || 1, reporterId: text(row.reporterId) || null,
    repairerId: text(row.repairerId) || null, confirmerId: text(row.confirmerId) || null,
    no: text(row.no), moldNo: text(row.moldNo), partNo: text(row.partNo), partName: text(row.partName),
    site: text(row.site) || '注塑', abnormalType: text(row.abnormalType), priority: text(row.priority),
    queueNo: text(row.queueNo), defect: text(row.defect), reporter: text(row.reporter), dept: text(row.dept),
    repairer: text(row.repairer), confirmer: text(row.confirmer),
    openDate: text(row.openDate) || null, reqDate: text(row.reqDate) || null, firstReplyDate: text(row.firstReplyDate) || null,
    replyDate: text(row.replyDate) || null, arriveDate: text(row.arriveDate) || null, trialDate: text(row.trialDate) || null,
    confirmDate: text(row.confirmDate) || null, urgentDate: text(row.urgentDate) || null,
    result: text(row.result), cause: text(row.cause), action: text(row.action), remark: text(row.remark),
    acceptDate: text(row.acceptDate) || null, acceptResult: text(row.acceptResult), acceptRemark: text(row.acceptRemark),
    urgeCount: Number(row.urgeCount) || 0, lastUrgeAt: text(row.lastUrgeAt) || null,
    source: text(row.source), updatedAt: text(row.updatedAt) || null, updatedBy: text(row.updatedBy),
    repairDept, status, judge, perms, myRole,
    sla: { ...sla, replyDue: sla.replyDue || null, trialDue: sla.trialDue || null, confirmDue: sla.confirmDue || null },
  }
}

function logScalar(value: unknown) {
  return value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? value : undefined
}

function recentLog(log: MaintenanceRow['log']): MaintenanceOrderDetailVo['log'] {
  if (!Array.isArray(log)) return []
  return log.slice(-30).reverse().flatMap(entry => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return []
    return [{
      at: text(entry.at) || undefined, by: text(entry.by) || undefined, action: text(entry.action) || undefined,
      field: text(entry.field) || undefined, label: text(entry.label) || undefined,
      actorId: text(entry.actorId) || undefined,
      changes: Array.isArray(entry.changes) ? entry.changes.flatMap(change => {
        if (!change || typeof change !== 'object' || Array.isArray(change)) return []
        const item = change as Record<string, unknown>
        return text(item.field) ? [{ field: text(item.field), from: logScalar(item.from), to: logScalar(item.to) }] : []
      }) : undefined,
      from: logScalar(entry.from), to: logScalar(entry.to),
    }]
  })
}

@Injectable()
export class MaintenanceQueryService {
  constructor(
    private readonly repository: MaintenanceQueryRepository,
    private readonly transactions: MaintenanceRepository,
    private readonly access: MaintenanceAccessService,
  ) {}

  findOrders(digest: string, query: FindMaintenanceOrdersDto): Promise<MaintenancePageVo> {
    const { page, pageSize } = query
    const { skip: offset, take: limit } = pageOffset(query)
    return this.readV2(digest, query.site, async (queries, access) => {
      const { total, repairs } = await queries.orderPage(scope(access, query), { ...query, limit, offset })
      return { list: await queries.orderViews(repairs, access), total, page, pageSize }
    })
  }

  findOrder(digest: string, site: string | undefined, id: string): Promise<MaintenanceOrderDetailVo> {
    return this.readV2(digest, site, async (queries, access) => {
      const order = await queries.detail(access.site, id)
      if (!order) throw new NotFoundException('修模单不存在')
      const [view] = await queries.orderViews([order], access)
      const closed = ['已结案', '待返修'].includes(view.status)
      const mine = order.reporterId === access.personnel.id
        || (!!access.personnel.dept && order.dept === access.personnel.dept) || access.permissions.manage
      return { ...view, log: recentLog(order.log), actions: {
        claim: access.permissions.repair && !order.repairer && !closed,
        urge: mine && !closed,
        accept: mine && closed && order.acceptResult !== '合格',
        delete: access.permissions.admin,
      } }
    })
  }

  ledgerSummary(digest: string, site?: string): Promise<MaintenanceLedgerSummaryVo> {
    return this.readV2(digest, site, async (queries, access) => ({
      ...await queries.ledgerSummary(access.site), today: access.today, site: access.site, granularity: 'month',
    }))
  }

  exportOrders(digest: string, query: MaintenanceOrderFiltersDto) {
    return this.readV2(digest, query.site, async (queries, access) => {
      const rows = await queries.orderExport(scope(access, query), query)
      const list = await queries.orderViews(rows, access)
      return { body: '\ufeff' + ledgerCsvLines(list, true).join('\r\n'), today: access.today }
    })
  }

  private readV2<T>(digest: string, site: string | undefined,
    read: (queries: MaintenanceReadQueries, access: MaintenanceAccess) => Promise<T>) {
    return this.transactions.run(false, async tx => {
      const access = await this.access.resolveAccess(tx, digest, site ?? '')
      return read(this.inSnapshot(tx), access)
    })
  }

  /** 兼容规则先鉴权，再把已授权厂区传给当前事务的查询。 */
  inSnapshot(tx: Prisma.TransactionClient) {
    return {
      page: async (params: URLSearchParams, site: string, reporter: string, today: string) => {
        const query = Object.assign(pagination(params), filters(params))
        const result = await this.repository.page(tx, { site, reporter, today }, query)
        return { ...result, limit: query.limit, offset: query.offset }
      },
      exportLedger: (params: URLSearchParams, site: string, reporter: string, today: string) =>
        this.repository.exportLedger(tx, { site, reporter, today }, filters(params)),
      orderPage: (scope: MaintenanceQueryScope, query: MaintenancePageQuery) =>
        this.repository.page(tx, scope, query),
      orderExport: (scope: MaintenanceQueryScope, query: MaintenanceFilters) =>
        this.repository.exportLedger(tx, scope, query, 'ledger'),
      orderViews: async (rows: MaintenanceRow[], access: MaintenanceAccess) => {
        const names = [...new Set(rows.flatMap(row => typeof row.repairer === 'string' && row.repairer ? [row.repairer] : []))]
        const users = await this.repository.repairDepartments(tx, names)
        const rules = createMaintenanceRules({ users }, access.today)
        return rows.map(row => orderView(row, rules, access.personnel))
      },
      detail: (site: string, id: string) => this.repository.detail(tx, site, id),
      ledgerSummary: (site: string) => this.repository.ledgerSummary(tx, site, 60),
      statsRows: (site: string) => this.repository.statsRows(tx, site),
      todo: (scope: MaintenanceTodoScope, countsOnly: boolean) => this.repository.todo(tx, scope, countsOnly),
    }
  }
}

export type MaintenanceReadQueries = ReturnType<MaintenanceQueryService['inSnapshot']>
