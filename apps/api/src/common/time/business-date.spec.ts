import { describe, expect, it } from 'vitest'
import { businessDate, isBusinessDate } from './business-date'

describe('business dates', () => {
  it('moves to the next Shanghai date at 16:00 UTC', () => {
    expect(businessDate(new Date('2026-12-09T16:00:00Z'))).toBe('2026-12-10')
  })

  it('rejects invalid dates and accepts leap days', () => {
    expect(isBusinessDate('2026-02-30')).toBe(false)
    expect(isBusinessDate('2024-02-29')).toBe(true)
    expect(isBusinessDate('2026-2-01')).toBe(false)
  })
})
