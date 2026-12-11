import { request, type Page } from '@/utils/request'
import type { ListQuery } from '@/components/crud/list-query'

export const repairStatuses = ['待接单', '已接单', '维修中', '待试模', '待确认', '待判定', '已结案', '待返修']
export const abnormalTypes = ['生产异常', '末件报修', '模具改善', '投诉异常', '设变', '投诉报修']
export const repairPriorities = ['普通', '特急']
export const repairDates = ['openDate', 'reqDate', 'firstReplyDate', 'replyDate', 'arriveDate', 'trialDate', 'confirmDate'] as const
export const repairAccounts = ['reporterId', 'repairerId', 'confirmerId'] as const
export type RepairScope = 'all' | 'mine' | 'open' | 'overdue'
export type Granularity = 'day' | 'week' | 'month' | 'year'
export type RepairField = typeof repairDates[number] | typeof repairAccounts[number] | 'partNo' | 'partName' |
  'abnormalType' | 'priority' | 'defect' | 'cause' | 'action' | 'remark' | 'result'
export type NewRepair = { moldNo: string } & Partial<Record<RepairField, string | null>>
export type RepairPatch = { version: number } & Partial<Record<RepairField, string | null>>

export interface RepairSummary {
  id: string
  no: string
  moldNo: string
  partNo: string
  partName: string
  abnormalType: string
  priority: string
  status: string
  version: number
  openDate: string | null
  reqDate: string | null
  reporterName: string
  repairerName: string
  confirmerName: string
  result: string | null
}

export interface RepairSla {
  replyDue: string | null
  replyOk: boolean | null
  trialDue: string | null
  trialOk: boolean | null
  confirmDue: string | null
  confirmOk: boolean | null
  overdueReply: boolean
  overdueTrial: boolean
  overdueConfirm: boolean
  overdueClose: boolean
}

export type RepairDetail = RepairSummary & Record<RepairField, string | null> & {
  writableFields: RepairField[]
  canClaim: boolean
  canRework: boolean
  original: { id: string; no: string } | null
  rework: { id: string; no: string } | null
  sla: RepairSla
  history: { id: string; action: string; actorName: string; at: string; changes: Record<string, unknown> }[]
}

export interface RepairMold {
  id: string
  moldNo: string
  partNo: string
  partName: string
  count: number
  open: number
  ng: number
  latestId: string
  latestNo: string
  latestDate: string | null
  latestStatus: string
  repairers: string[]
}
export interface Rate {
  numerator: number
  denominator: number
  rate: number | null
}
export interface RepairMetrics {
  orders: number
  judged: number
  open: number
  overdueReply: number
  overdueClose: number
  plan: Rate
  firstPass: Rate
  reply: Rate
  promise: Rate
  ok: Rate
  averageReplyDays: number | null
  medianReplyDays: number | null
}
export type DateRange = { from?: string; to?: string }
export interface RepairStats {
  today: string
  total: number
  periodOrders: number
  closedThisMonth: number
  metrics: RepairMetrics
  byStatus: Record<string, number>
  byType: Record<string, number>
  trend: Record<string, number>
  byRepairer: (RepairMetrics & { id: string; name: string })[]
}
export interface RepairSummaryReport {
  totals: RepairMetrics
  buckets: (RepairMetrics & { key: string })[]
}

const repairUrl = (id: string) => '/repairs/' + encodeURIComponent(id)
const params = (values: Record<string, unknown>) => Object.fromEntries(Object.entries(values)
  .filter(([, value]) => value !== '' && value !== undefined))

export function listRepairs(query: ListQuery & Record<string, unknown>) {
  return request<Page<RepairSummary>>({ url: '/repairs', params: params(query) })
}

export function getRepair(id: string) {
  return request<RepairDetail>({ url: repairUrl(id) })
}

export function createRepair(data: NewRepair) {
  return request<RepairDetail>({ url: '/repairs', method: 'POST', data })
}

export function updateRepair(id: string, data: RepairPatch) {
  return request<{ id: string; updated: true }>({ url: repairUrl(id), method: 'PATCH', data })
}

export function claimRepair(id: string, version: number) {
  return request<{ id: string; updated: true }>({ url: repairUrl(id) + '/claim', method: 'POST', data: { version } })
}

export function reworkRepair(id: string, version: number) {
  return request<RepairDetail>({ url: repairUrl(id) + '/rework', method: 'POST', data: { version } })
}

export function deleteRepair(id: string, version: number) {
  return request<{ id: string; deleted: true }>({ url: repairUrl(id), method: 'DELETE', data: { version } })
}

export function listRepairMolds(query: ListQuery & Record<string, unknown>) {
  return request<Page<RepairMold>>({ url: '/repair-molds', params: params(query) })
}

export function getRepairStats(range: DateRange) {
  return request<RepairStats>({ url: '/repairs/stats', params: params(range) })
}

export function getRepairSummary(range: DateRange, granularity: Granularity) {
  return request<RepairSummaryReport>({ url: '/repairs/summary', params: params({ ...range, granularity }) })
}
