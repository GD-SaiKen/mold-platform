import type { Prisma } from '@/generated/prisma/client'
import { expect, it, vi } from 'vitest'

import { CredentialService } from '@/modules/auth/credential.service'
import {
  collectMaintenanceReplacementBackup,
  prepareMaintenanceReplacement,
  reconcileMaintenance,
} from './maintenance-replacement'
import type { MaintenanceSnapshot } from './maintenance-snapshot'

const snapshot: MaintenanceSnapshot = {
  users: [
    {
      id: 'u1', username: 'u1', name: '用户一', salt: 'old-salt', passwordHash: 'a'.repeat(64),
      disabled: true, repairTeam: true, repairLeader: false, roles: ['维修'], compatibilityFlag: 'keep-me',
    },
    { id: 'u2', username: 'u2', name: '用户二', salt: 'old-salt-2', passwordHash: 'b'.repeat(64) },
  ],
  repairs: [
    { id: 'r1', log: [{ at: 'one' }, { at: 'two' }] },
    { id: 'r2', log: [{ at: 'three' }] },
  ],
  attendance: { '2026-12': { rows: [] } },
}

it('replaces every maintenance credential and preserves compatible business fields', async () => {
  const hashNew = vi.fn(async (password: string) => `new-hash-${password}-${hashNew.mock.calls.length}`)
  const credentials = { hashNew } as unknown as CredentialService

  const result = await prepareMaintenanceReplacement(snapshot, 'Aasd1234', credentials)

  expect(hashNew).toHaveBeenCalledTimes(2)
  expect(hashNew).toHaveBeenNthCalledWith(1, 'Aasd1234')
  expect(hashNew).toHaveBeenNthCalledWith(2, 'Aasd1234')
  expect(result.users[0]).toMatchObject({
    id: 'u1',
    passwordHash: 'new-hash-Aasd1234-1',
    mustChangePwd: false,
    disabled: true,
    repairTeam: true,
    repairLeader: false,
    roles: ['维修'],
    compatibilityFlag: 'keep-me',
  })
  expect(result.users[0]).not.toHaveProperty('salt')
  expect(result.users[1]).not.toHaveProperty('salt')
  expect(snapshot.users[0]).toHaveProperty('salt', 'old-salt')
})

it('reconciles maintenance rows and embedded repair logs without mutation', () => {
  expect(reconcileMaintenance(snapshot)).toEqual({ users: 2, repairs: 2, attendanceMonths: 1, logs: 3 })
  expect(snapshot.repairs[0].log).toHaveLength(2)
})

it('collects the replacement backup without overlapping transaction queries', async () => {
  let active = false
  const query = <T>(value: T) => vi.fn(async () => {
    if (active) throw new Error('transaction query overlap')
    active = true
    await new Promise((resolve) => setTimeout(resolve, 0))
    active = false
    return value
  })
  const tx = {
    maintenanceAccount: { findMany: query([]) },
    maintenanceOrder: { findMany: query([]) },
    maintenanceAttendance: { findMany: query([]) },
    maintenanceSession: { count: query(0) },
    maintenanceImport: { count: query(0) },
  } as unknown as Prisma.TransactionClient

  await expect(collectMaintenanceReplacementBackup(tx)).resolves.toMatchObject({
    counts: { accounts: 0, orders: 0, attendanceMonths: 0, sessions: 0, imports: 0 },
  })
})
