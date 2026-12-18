/**
 * @file 生产模具维护台账客户端
 * @description 读取当前授权厂区的工单、近期历史及全部命中的 CSV
 * @author Codex
 * @date 2026-12-17
 */
import type { Page } from '@/utils/request'

import { useMaintenanceApi } from './maintenance'

export type LedgerFilters = Partial<Record<
  'scope' | 'status' | 'type' | 'repairer' | 'moldNo' | 'q' | 'from' | 'to' | 'dept' | 'mine' | 'accept' | 'pri' | 'missing' | 'judge',
  string
>>

export type LedgerQuery = LedgerFilters & { site: string; page: number; pageSize: number }

export interface OrderItem {
  id: string
  no: string
  site: string
  moldNo: string
  partNo: string
  partName: string
  abnormalType: string
  priority: string
  queueNo: string
  defect: string
  reporter: string
  dept: string
  repairer: string
  repairDept: string
  confirmer: string
  openDate: string | null
  status: string
}

type LogValue = string | number | boolean | null

export interface OrderDetail extends OrderItem {
  version: number
  reporterId: string | null
  repairerId: string | null
  confirmerId: string | null
  actions: { claim: boolean; urge: boolean; accept: boolean; delete: boolean }
  reqDate: string | null
  firstReplyDate: string | null
  replyDate: string | null
  arriveDate: string | null
  trialDate: string | null
  confirmDate: string | null
  urgentDate: string | null
  result: string
  cause: string
  action: string
  remark: string
  acceptDate: string | null
  acceptResult: string
  acceptRemark: string
  urgeCount: number
  lastUrgeAt: string | null
  source: string
  updatedAt: string | null
  updatedBy: string
  myRole: string
  perms: string[]
  sla: {
    replyDue: string | null
    replyOk: boolean | null
    trialDue: string | null
    trialOk: boolean | null
    confirmDue: string | null
    confirmOk: boolean | null
    overdueReply: boolean
    overdueClose: boolean
    cycleDays: number | null
    ageDays: number | null
  }
  judge: { n: string; t: string; u: string; v: string; w: string; pr: string; jump: boolean }
  log: { at?: string; by?: string; action?: string; field?: string; label?: string; from?: LogValue; to?: LogValue }[]
}

export function useMaintenanceLedgerApi() {
  const { requestForSite, downloadForSite } = useMaintenanceApi()
  const base = '/maintenance/v2'

  function listOrders({ site, ...params }: LedgerQuery): Promise<Page<OrderItem>> {
    return requestForSite(site, { url: base + '/repairs', params })
  }

  function getOrder(id: string, site: string): Promise<OrderDetail> {
    return requestForSite(site, { url: base + '/repairs/' + encodeURIComponent(id) })
  }

  function exportOrders(site: string, params: LedgerFilters): Promise<Blob> {
    return downloadForSite(site, { url: base + '/ledger.csv', params })
  }

  return { listOrders, getOrder, exportOrders }
}
