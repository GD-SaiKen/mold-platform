import { dateString } from '@/common/time/date-field'
import { businessDate } from '@/common/time/business-date'
import type { CurrentUserVo } from '@/modules/auth/vo/current-user.vo'
import type { RepairRecord } from './persistence/repairs.repository'
import { repairCapabilities } from './repair-permissions'
import { computeRepairSla } from './repair-sla'

export function repairSummary(order: RepairRecord, actor: CurrentUserVo) {
  const { status } = repairCapabilities(actor, order)
  return {
    id: order.id, no: order.no, moldNo: order.moldNo, partNo: order.partNo, partName: order.partName,
    abnormalType: order.abnormalType, priority: order.priority, status, version: order.version,
    openDate: dateString(order.openDate), reqDate: dateString(order.reqDate),
    reporterName: order.reporterName, repairerName: order.repairerName, confirmerName: order.confirmerName,
    result: order.result,
  }
}

export function repairDetail(order: RepairRecord, actor: CurrentUserVo) {
  const link = (item: RepairRecord['original']) => item && !item.delFlag ? { id: item.id, no: item.no } : null
  return {
    ...repairSummary(order, actor), ...repairCapabilities(actor, order),
    reporterId: order.reporterId, repairerId: order.repairerId, confirmerId: order.confirmerId,
    defect: order.defect, cause: order.cause, action: order.action, remark: order.remark,
    firstReplyDate: dateString(order.firstReplyDate), replyDate: dateString(order.replyDate),
    arriveDate: dateString(order.arriveDate), trialDate: dateString(order.trialDate), confirmDate: dateString(order.confirmDate),
    original: link(order.original), rework: link(order.rework), updatedAt: order.updatedAt.toISOString(),
    sla: computeRepairSla(order, businessDate(new Date())),
  }
}
