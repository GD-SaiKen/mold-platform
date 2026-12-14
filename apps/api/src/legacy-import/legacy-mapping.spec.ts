import { expect, it } from 'vitest'
import { mapLegacySnapshot } from './legacy-mapping'
import { stageDefinitions } from '@/modules/molds/stage-definitions'

const legacyUser = (id: string) => ({ id, username: id, name: '同名', salt: 'synthetic', passwordHash: 'a'.repeat(64) })
const mold = {
  id: 'legacy-mold', code: 'M-1', species: '测试', status: '在制', assignments: { 模钳工: '同名' },
  stages: stageDefinitions.map((item) => ({ ...item, planDate: item.code === 'S10' ? '待定' : '',
    completeDate: item.code === 'S10' ? '2026-02-30' : '', progress: 0 })),
}

it('preserves invalid raw dates and denies ambiguous assignments', () => {
  const result = mapLegacySnapshot({ users: [legacyUser('a'), legacyUser('b')], molds: [mold], repairs: [] })
  expect(result.errors).toEqual([])
  expect(result.assignments).toEqual([{ moldId: mold.id, role: '模钳工', userId: null, displayName: '同名' }])
  expect(result.stages[0]).toMatchObject({ planDate: null, completeDate: null })
  expect(result.anomalies.map(({ raw }) => raw)).toEqual(['待定', '2026-02-30'])
  expect(result.identityReview).toEqual([expect.objectContaining({ reason: 'ambiguous' })])
})

it('reports duplicate business IDs and unverified grants as blockers', () => {
  const result = mapLegacySnapshot({
    users: [{ ...legacyUser('a'), fieldGrants: { S99: ['progress'] } }],
    molds: [mold, { ...mold, id: 'duplicate' }], repairs: [],
  })
  expect(result.errors).toHaveLength(2)
})

it('uses replacement credentials without validating legacy hashes', () => {
  const result = mapLegacySnapshot({
    users: [{ ...legacyUser('a'), salt: '', passwordHash: 'invalid', mustChangePwd: true }],
    molds: [],
    repairs: [],
  }, { replacementPasswordHashes: new Map([['a', 'replacement-hash-a']]) })

  expect(result.errors).not.toContainEqual(expect.objectContaining({ reason: 'invalid-legacy-hash' }))
  expect(result.users[0]).toMatchObject({
    passwordHash: 'replacement-hash-a',
    legacySalt: null,
    mustChangePassword: false,
  })
})

it('blocks replacement when a user has no replacement hash', () => {
  const result = mapLegacySnapshot({
    users: [legacyUser('a'), legacyUser('b')],
    molds: [],
    repairs: [],
  }, { replacementPasswordHashes: new Map([['a', 'replacement-hash-a']]) })

  expect(result.errors).toContainEqual({
    entity: 'user',
    sourceId: 'b',
    field: 'credential',
    reason: 'missing-replacement-hash',
  })
})

it('still validates legacy credentials when replacement is not requested', () => {
  const result = mapLegacySnapshot({
    users: [{ ...legacyUser('a'), salt: '', passwordHash: 'invalid' }],
    molds: [],
    repairs: [],
  })

  expect(result.errors).toContainEqual(expect.objectContaining({
    sourceId: 'a',
    field: 'credential',
    reason: 'invalid-legacy-hash',
  }))
})
