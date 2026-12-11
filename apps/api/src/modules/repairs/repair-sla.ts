import { addDays, daysBetween } from '@/common/time/calendar-days'
import { dateString } from '@/common/time/date-field'

type NodeDate = Date | string | null
export interface SlaOrder {
  result: string | null
  openDate: NodeDate
  reqDate: NodeDate
  firstReplyDate: NodeDate
  replyDate: NodeDate
  arriveDate: NodeDate
  trialDate: NodeDate
  confirmDate: NodeDate
}

const day = (value: NodeDate) => typeof value === 'string' ? value : dateString(value)

function checkpoint(start: string | null, actual: string | null, grace: number, today: string, open: boolean) {
  const due = start ? addDays(start, grace) : null
  return { due, ok: due && actual ? actual <= due : null, overdue: !!(open && due && !actual && due < today) }
}

export function computeRepairSla(order: SlaOrder, today: string) {
  const open = order.result !== 'OK' && order.result !== 'NG'
  const opened = day(order.openDate)
  const target = day(order.reqDate)
  const replied = day(order.firstReplyDate) ?? day(order.replyDate)
  const trialDate = day(order.trialDate)
  const reply = checkpoint(opened, replied, 2, today, open)
  const trial = checkpoint(day(order.arriveDate), trialDate, 2, today, open)
  const confirm = checkpoint(trialDate, day(order.confirmDate), 1, today, open)
  const elapsed = opened && replied ? daysBetween(opened, replied) : null
  return {
    replyDue: reply.due, replyOk: reply.ok, overdueReply: reply.overdue,
    trialDue: trial.due, trialOk: trial.ok, overdueTrial: trial.overdue,
    confirmDue: confirm.due, confirmOk: confirm.ok, overdueConfirm: confirm.overdue,
    overdueClose: !!(open && target && target < today),
    replyDays: elapsed !== null && elapsed >= 0 && elapsed <= 365 ? elapsed : null,
    ageDays: opened ? daysBetween(opened, today) : null,
  }
}

export function isRepairOverdue(order: SlaOrder, today: string) {
  const sla = computeRepairSla(order, today)
  return sla.overdueReply || sla.overdueTrial || sla.overdueConfirm || sla.overdueClose
}
