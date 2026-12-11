import type { CurrentUserVo } from '@/modules/auth/vo/current-user.vo'
import { deriveRepairStatus, repairFields, type RepairField, type RepairNodes } from './repair-status'

interface IdentifiedOrder extends RepairNodes {
  reporterId: string | null
  confirmerId: string | null
  confirmerName: string
  rework?: { id: string } | null
}

export function repairCapabilities(user: CurrentUserVo, order: IdentifiedOrder) {
  const { admin, repairLeader, repairTeam } = user.permissions
  const leader = admin || repairLeader
  const status = deriveRepairStatus(order)
  const repairer = user.id === order.repairerId
  const confirmer = user.id === order.confirmerId || (!order.confirmerId && !order.confirmerName && repairer)
  const fields = new Set<RepairField>(leader ? repairFields : [])
  if (user.id === order.reporterId && status === '待接单') {
    for (const field of ['partNo', 'partName', 'abnormalType', 'priority', 'reqDate', 'defect'] as const) fields.add(field)
  }
  if (repairer && ['已接单', '维修中', '待试模'].includes(status)) {
    for (const field of ['firstReplyDate', 'replyDate', 'arriveDate', 'cause', 'action', 'remark'] as const) fields.add(field)
  }
  if (confirmer && ['待试模', '待确认', '待判定'].includes(status)) fields.add('trialDate')
  if (confirmer && ['待确认', '待判定'].includes(status)) {
    fields.add('confirmDate')
    fields.add('result')
  }
  return {
    status, writableFields: [...fields], canClaim: (leader || repairTeam) && status === '待接单',
    canRework: (leader || repairer) && status === '待返修' && !order.rework,
  }
}
