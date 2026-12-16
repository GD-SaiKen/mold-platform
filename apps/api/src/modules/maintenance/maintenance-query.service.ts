/**
 * @file 维护平台读用例
 * @description 将已鉴权的原版读取请求限定到同一快照
 * @author Codex
 * @date 2026-12-16
 */
import type { Prisma } from '@/generated/prisma/client'
import type { MaintenanceFilters, MaintenanceTodoScope } from '@/modules/maintenance/persistence/maintenance-query.repository'

import { Injectable } from '@nestjs/common'
import { validateSync } from 'class-validator'
import { MaintenanceLedgerQueryDto } from '@/modules/maintenance/dto/maintenance-ledger-query.dto'
import { MaintenanceQueryRepository } from '@/modules/maintenance/persistence/maintenance-query.repository'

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

@Injectable()
export class MaintenanceQueryService {
  constructor(private readonly repository: MaintenanceQueryRepository) {}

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
      detail: (site: string, id: string) => this.repository.detail(tx, site, id),
      ledgerSummary: (site: string) => this.repository.ledgerSummary(tx, site, 60),
      statsRows: (site: string) => this.repository.statsRows(tx, site),
      todo: (scope: MaintenanceTodoScope, countsOnly: boolean) => this.repository.todo(tx, scope, countsOnly),
    }
  }
}

export type MaintenanceReadQueries = ReturnType<MaintenanceQueryService['inSnapshot']>
