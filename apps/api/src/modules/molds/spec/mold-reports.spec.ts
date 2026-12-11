import { describe, expect, it } from 'vitest'
import { calculateAchievement } from '../mold-achievement'

describe('mold reports', () => {
  it('uses the month of the plan and requires a completion date', () => {
    const data = calculateAchievement([
      { code: 'S90', person: '钳工', planned: '2026-11-30', completed: '2026-12-01', invalidPlan: false },
      { code: 'S90', person: '钳工', planned: '2026-11-28', completed: null, invalidPlan: false },
    ], { year: 2026, month: 11 }, '2026-12-10')
    expect(data.month[0]).toMatchObject({ month: '2026-11', planned: 2, late: 1, unfinished: 1, overdue: 1, rate: 0 })
    expect(data.stage.find(({ stage }) => stage === 'S10')?.rate).toBeNull()
  })
})
