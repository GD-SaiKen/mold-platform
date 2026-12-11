import { expect, it } from 'vitest'
import { writableStageFields } from './stage-permissions'

it('grants supervisors their own stages and separately granted fields in other stages', () => {
  const permissions = { admin: false, canCreateMolds: false, repairTeam: false, repairLeader: false,
    supervisorRoles: ['模设计'], fieldGrants: { S30: ['progress'] } }
  expect(writableStageFields(permissions, { code: 'S10', role: '模设计' }))
    .toEqual(['planDate', 'startDate', 'completeDate', 'progress'])
  expect(writableStageFields(permissions, { code: 'S30', role: '模钳工' })).toEqual(['progress'])
  expect(writableStageFields(permissions, { code: 'S31', role: '模钳工' })).toEqual([])
})
