import { expect, it } from 'vitest'
import { repairPatch } from '@/components/repair-order-form/repair-form'
import type { RepairDetail } from '@/api/repairs'

it('submits only changed and writable nodes, including explicit clears', () => {
  const order = { version: 7, writableFields: ['confirmDate', 'result'], confirmDate: '2026-12-11', result: 'NG' } as RepairDetail
  expect(repairPatch(order, { confirmDate: '2026-12-11', result: '', repairerId: 'other' })).toEqual({ version: 7, result: null })
})
