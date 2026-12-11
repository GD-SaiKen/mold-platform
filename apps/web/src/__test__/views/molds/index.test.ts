import { describe, expect, it } from 'vitest'
import { createListQuery, nextListQuery } from '@/components/crud/list-query'

describe('mold list pagination', () => {
  it('requests 20 rows initially and resets to page 1 on a filter change', () => {
    const query = createListQuery({ q: '', mine: false })
    expect(query).toEqual({ q: '', mine: false, page: 1, pageSize: 20 })
    expect(nextListQuery({ ...query, page: 3 }, { q: 'M-01' }))
      .toEqual({ q: 'M-01', mine: false, page: 1, pageSize: 20 })
  })
})
