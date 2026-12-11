import { expect, it } from 'vitest'
import { deriveRepairStatus } from '../repair-status'

it('derives all eight states from the latest completed node', () => {
  const order = {
    repairerId: null as string | null, repairerName: '', firstReplyDate: null as string | null,
    replyDate: null, arriveDate: null as string | null, trialDate: null as string | null,
    confirmDate: null as string | null, result: null as string | null,
  }
  const date = '2026-12-10'
  expect(deriveRepairStatus(order)).toBe('待接单')
  order.repairerId = 'person'
  expect(deriveRepairStatus(order)).toBe('已接单')
  order.firstReplyDate = date
  expect(deriveRepairStatus(order)).toBe('维修中')
  order.arriveDate = date
  expect(deriveRepairStatus(order)).toBe('待试模')
  order.trialDate = date
  expect(deriveRepairStatus(order)).toBe('待确认')
  order.confirmDate = date
  expect(deriveRepairStatus(order)).toBe('待判定')
  order.result = 'OK'
  expect(deriveRepairStatus(order)).toBe('已结案')
  order.result = 'NG'
  expect(deriveRepairStatus(order)).toBe('待返修')
})
