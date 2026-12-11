import { expect, it } from 'vitest'
import { addDays } from '@/common/time/calendar-days'
import { bucketKey, firstRepairs, repairMetrics, type MetricOrder } from '../repair-metrics'
import { computeRepairSla } from '../repair-sla'

const base: MetricOrder = {
  id: 'first', moldNo: 'M-01', openDate: '2026-12-08', firstReplyDate: '2026-12-10', replyDate: null,
  arriveDate: '2026-12-11', trialDate: '2026-12-13', confirmDate: '2026-12-14', reqDate: '2026-12-14',
  result: 'NG', sourceOrder: 0, orderSequence: 1n,
}

it('treats all three SLA deadlines as inclusive and uses ISO weeks', () => {
  expect(computeRepairSla(base, '2026-12-20')).toMatchObject({
    replyDue: '2026-12-10', replyOk: true, trialDue: '2026-12-13', trialOk: true,
    confirmDue: '2026-12-14', confirmOk: true, overdueClose: false,
  })
  expect(bucketKey('2025-12-31', 'week')).toBe('2026-W01')
})

it('uses the full history for first-pass rates and filters the cycle duration', () => {
  const rework = { ...base, id: 'rework', openDate: '2026-12-12', result: 'OK', sourceOrder: null, orderSequence: 2n }
  const first = firstRepairs([rework, base])
  expect(repairMetrics([rework], first, '2026-12-20').firstPass).toEqual({ numerator: 0, denominator: 0, rate: null })
  const rows = [-1, 365, 366].map((days) => ({ ...base, firstReplyDate: addDays(base.openDate!, days) }))
  expect(repairMetrics(rows, first, '2026-12-20')).toMatchObject({ averageReplyDays: 365, medianReplyDays: 365 })
})
