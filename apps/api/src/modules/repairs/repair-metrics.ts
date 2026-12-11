import { addDays, daysBetween } from '@/common/time/calendar-days'
import { computeRepairSla } from './repair-sla'

export const granularities = ['day', 'week', 'month', 'year'] as const
export type Granularity = typeof granularities[number]

export interface MetricOrder {
  id: string
  moldNo: string
  openDate: string | null
  reqDate: string | null
  firstReplyDate: string | null
  replyDate: string | null
  arriveDate: string | null
  trialDate: string | null
  confirmDate: string | null
  result: string | null
  sourceOrder: number | null
  orderSequence: bigint
}

export function compareRepairHistory(left: MetricOrder, right: MetricOrder) {
  return (left.openDate ?? '9999-99-99').localeCompare(right.openDate ?? '9999-99-99') ||
    (left.sourceOrder ?? Number.MAX_SAFE_INTEGER) - (right.sourceOrder ?? Number.MAX_SAFE_INTEGER) ||
    (left.orderSequence === right.orderSequence ? 0 : left.orderSequence < right.orderSequence ? -1 : 1)
}

export function firstRepairs(rows: MetricOrder[]) {
  const first = new Map<string, MetricOrder>()
  for (const order of rows) {
    const previous = first.get(order.moldNo)
    if (!previous || compareRepairHistory(order, previous) < 0) first.set(order.moldNo, order)
  }
  return first
}

function rate(numerator: number, denominator: number) {
  return { numerator, denominator, rate: denominator ? numerator / denominator : null }
}

export function repairMetrics(rows: MetricOrder[], firstByMold: ReadonlyMap<string, MetricOrder>, today: string) {
  const judged = rows.filter((row) => row.result === 'OK' || row.result === 'NG')
  const planned = judged.filter((row) => row.reqDate && row.confirmDate)
  const promise = rows.filter((row) => row.replyDate && row.reqDate)
  const first = judged.filter((row) => firstByMold.get(row.moldNo)?.id === row.id)
  const sla = rows.map((row) => computeRepairSla(row, today))
  const replied = sla.filter((value) => value.replyOk !== null)
  const durations = replied.flatMap((value) => value.replyDays === null ? [] : [value.replyDays]).sort((a, b) => a - b)
  const mid = Math.floor(durations.length / 2)
  return {
    orders: rows.length, judged: judged.length, open: rows.length - judged.length,
    overdueReply: sla.filter((value) => value.overdueReply).length, overdueClose: sla.filter((value) => value.overdueClose).length,
    plan: rate(planned.filter((row) => row.confirmDate! <= row.reqDate!).length, planned.length),
    promise: rate(promise.filter((row) => row.replyDate! <= row.reqDate!).length, promise.length),
    firstPass: rate(first.filter((row) => row.result === 'OK').length, first.length),
    reply: rate(replied.filter((value) => value.replyOk).length, replied.length),
    ok: rate(judged.filter((row) => row.result === 'OK').length, judged.length),
    averageReplyDays: durations.length ? durations.reduce((total, value) => total + value, 0) / durations.length : null,
    medianReplyDays: durations.length ? (durations[mid] + durations[Math.floor((durations.length - 1) / 2)]) / 2 : null,
  }
}

export function bucketKey(date: string, granularity: Granularity) {
  if (granularity === 'day') return date
  if (granularity === 'month') return date.slice(0, 7)
  if (granularity === 'year') return date.slice(0, 4)
  const offset = (new Date(date).getUTCDay() + 6) % 7
  const thursday = addDays(date, 3 - offset)
  const year = thursday.slice(0, 4)
  const week = Math.ceil((daysBetween(year + '-01-01', thursday) + 1) / 7)
  return year + '-W' + String(week).padStart(2, '0')
}
