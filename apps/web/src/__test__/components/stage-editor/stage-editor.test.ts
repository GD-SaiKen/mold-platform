import { describe, expect, it } from 'vitest'
import { stagePatch } from '@/components/stage-editor/stage-edit'
import type { MoldStage } from '@/api/molds'

const stage = {
  id: 'stage', code: 'S30', name: '到料', role: '模钳工',
  progress: 20, version: 3, planDate: '2026-12-11', startDate: null, completeDate: null,
  writableFields: ['progress', 'planDate'],
} as MoldStage

describe('stage editor writes', () => {
  it('does not submit a patch for a readonly stage', () => {
    expect(stagePatch({ ...stage, writableFields: [] }, { progress: 21 })).toBeNull()
  })

  it('sends only the changed authorized values and preserves explicit clears', () => {
    expect(stagePatch(stage, { progress: 20, planDate: null, startDate: '2026-12-10' }))
      .toEqual({ version: 3, planDate: null })
  })
})
