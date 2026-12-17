/**
 * @file 维护工单状态派生
 * @description 按规格 §4 顺序由节点字段派生八态，不导入状态
 * @author Codex
 * @date 2026-12-17
 */
import type { MaintenanceRow } from '@/modules/maintenance/maintenance-snapshot'

/** 原版台账状态顺序，供工作台按状态计数。 */
export const maintenanceStatuses = ['待接单', '已接单', '维修中', '待试模', '待确认', '待判定', '已结案', '待返修'] as const

/** 已结束：不再计入在修、回复与结案超期统计。 */
export const closedStatuses: readonly string[] = ['已结案', '待返修']

/**
 * 派生工单状态。规格 §4.3：OK、NG、确认日、试模日、到车间日、承诺或首次回复、维修人、均无，
 * 依次派生为已结案、待返修、待判定、待确认、待试模、维修中、已接单、待接单。
 * NG 优先于任何节点日期，OK 优先于 NG；两者都先于日期判断。
 * @param row - 兼容旧快照的工单行，字段可能缺失或为 null
 * @returns 八个状态文案之一
 */
export function statusOf(row: MaintenanceRow): string {
  if (row.result === 'OK') return '已结案'
  if (row.result === 'NG') return '待返修'
  if (row.confirmDate) return '待判定'
  if (row.trialDate) return '待确认'
  if (row.arriveDate) return '待试模'
  if (row.replyDate || row.firstReplyDate) return '维修中'
  if (row.repairer) return '已接单'
  return '待接单'
}

/**
 * 工单是否仍在处理中（非已结案、非待返修）。
 * @param row - 兼容旧快照的工单行
 * @returns 不在结束状态时为 true
 */
export function isOpen(row: MaintenanceRow): boolean {
  return !closedStatuses.includes(statusOf(row))
}
