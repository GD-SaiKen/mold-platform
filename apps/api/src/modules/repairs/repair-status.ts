export const repairStatuses = ['待接单', '已接单', '维修中', '待试模', '待确认', '待判定', '已结案', '待返修'] as const
export const abnormalTypes = ['生产异常', '末件报修', '模具改善', '投诉异常', '设变', '投诉报修'] as const
export const repairPriorities = ['普通', '特急'] as const
export const repairDateFields = ['openDate', 'reqDate', 'firstReplyDate', 'replyDate', 'arriveDate', 'trialDate', 'confirmDate'] as const
export const repairTextFields = ['partNo', 'partName', 'abnormalType', 'priority', 'defect', 'cause', 'action', 'remark'] as const
export const repairAccountFields = ['reporterId', 'repairerId', 'confirmerId'] as const
export const repairFields = [...repairDateFields, ...repairTextFields, ...repairAccountFields, 'result'] as const
export type RepairField = typeof repairFields[number]
export type RepairStatus = typeof repairStatuses[number]

type NodeDate = string | Date | null
export interface RepairNodes {
  result: string | null
  confirmDate: NodeDate
  trialDate: NodeDate
  arriveDate: NodeDate
  replyDate: NodeDate
  firstReplyDate: NodeDate
  repairerId: string | null
  repairerName: string
}

export function deriveRepairStatus(order: RepairNodes): RepairStatus {
  if (order.result === 'OK') return '已结案'
  if (order.result === 'NG') return '待返修'
  if (order.confirmDate) return '待判定'
  if (order.trialDate) return '待确认'
  if (order.arriveDate) return '待试模'
  if (order.replyDate || order.firstReplyDate) return '维修中'
  if (order.repairerId || order.repairerName) return '已接单'
  return '待接单'
}

export function isRepairOpen(order: RepairNodes) {
  return order.result !== 'OK' && order.result !== 'NG'
}
