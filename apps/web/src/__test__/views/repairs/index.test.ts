import { expect, it } from 'vitest'
import { repairDraftIssue } from '@/components/repair-order-form/repair-form'

it('requires the mold number and one subject field before posting a repair', () => {
  expect(repairDraftIssue({ moldNo: '  ', defect: '缺陷' })).toBe('请填写实际模号')
  expect(repairDraftIssue({ moldNo: 'M-1', defect: '  ' })).toBeTruthy()
  expect(repairDraftIssue({ moldNo: 'M-1', partName: '部件' })).toBeNull()
})
