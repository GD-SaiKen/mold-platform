import { resolve } from 'node:path'
import { PrismaPg } from '@prisma/adapter-pg'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { PrismaClient } from '@/generated/prisma/client'
import { CredentialService } from '@/modules/auth/credential.service'
import {
  type MaintenanceImportResult,
  MaintenanceRepository,
} from '@/modules/maintenance/maintenance.repository'
import {
  prepareMaintenanceReplacement,
  reconcileMaintenance,
  type MaintenanceReplacementBackup,
} from '@/modules/maintenance/maintenance-replacement'
import { readMaintenanceSnapshot } from '@/modules/maintenance/maintenance-snapshot'
import { PrismaService } from '@/common/prisma/prisma.service'

const url = process.env.LEGACY_TEST_DATABASE_URL
const prisma = url && /_legacy_test$/.test(new URL(url).pathname)
  ? new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) })
  : null

async function resetMaintenance() {
  if (!prisma) return
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE maintenance_sessions, maintenance_imports, maintenance_attendance,
      maintenance_orders, maintenance_accounts RESTART IDENTITY CASCADE
  `)
}

async function seedWrongTarget() {
  if (!prisma) throw new Error('LEGACY_TEST_DATABASE_URL must identify a dedicated *_legacy_test database')
  await prisma.maintenanceAccount.create({ data: {
    id: 'wrong-maintenance-user',
    payload: { id: 'wrong-maintenance-user', username: 'wrong', name: '错误账号', passwordHash: 'secret', salt: 'secret' },
  } })
  await prisma.maintenanceSession.create({ data: {
    digest: 'wrong-maintenance-session', userId: 'wrong-maintenance-user', createdAt: new Date(),
    expiresAt: new Date('2027-01-01T00:00:00Z'),
  } })
  await prisma.maintenanceOrder.create({ data: {
    id: 'wrong-maintenance-order', payload: { id: 'wrong-maintenance-order', log: [] },
  } })
  await prisma.maintenanceAttendance.create({ data: { month: '2020-01', payload: { rows: [] } } })
  await prisma.maintenanceImport.create({ data: { digest: 'wrong-maintenance-import' } })
}

function objectKeys(value: unknown): string[] {
  if (!value || typeof value !== 'object') return []
  if (Array.isArray(value)) return value.flatMap(objectKeys)
  return Object.entries(value).flatMap(([key, child]) => [key, ...objectKeys(child)])
}

beforeEach(resetMaintenance)
afterAll(async () => {
  await resetMaintenance()
  await prisma?.$disconnect()
})

describe.skipIf(!url)('maintenance authoritative import', () => {
  it('rolls back when the backup callback fails', async () => {
    if (!prisma) throw new Error('LEGACY_TEST_DATABASE_URL must identify a dedicated *_legacy_test database')
    await seedWrongTarget()
    const { digest, data } = await readMaintenanceSnapshot(resolve('test/fixtures/maintenance-synthetic.json'))
    const prepared = await prepareMaintenanceReplacement(data, 'Aasd1234', new CredentialService())
    const repository = new MaintenanceRepository(prisma as unknown as PrismaService)

    await expect(repository.import(digest, prepared, {
      mode: 'replace',
      writeBackup: async () => { throw new Error('backup failed') },
    })).rejects.toThrow('backup failed')
    expect(await prisma.maintenanceAccount.findUnique({ where: { id: 'wrong-maintenance-user' } })).not.toBeNull()
    expect(await prisma.maintenanceSession.count()).toBe(1)
  })

  it('replaces all maintenance data with stable ordering and is repeatable', async () => {
    if (!prisma) throw new Error('LEGACY_TEST_DATABASE_URL must identify a dedicated *_legacy_test database')
    await seedWrongTarget()
    const { digest, data } = await readMaintenanceSnapshot(resolve('test/fixtures/maintenance-synthetic.json'))
    const credentials = new CredentialService()
    const prepared = await prepareMaintenanceReplacement(data, 'Aasd1234', credentials)
    const repository = new MaintenanceRepository(prisma as unknown as PrismaService)
    let backup: MaintenanceReplacementBackup | undefined

    const result: MaintenanceImportResult = await repository.import(digest, prepared, {
      mode: 'replace',
      writeBackup: async (value) => { backup = value },
    })
    expect(result.status).toBe('replaced')
    expect(result.target).toEqual(reconcileMaintenance(prepared))
    expect(backup?.counts).toMatchObject({ accounts: 1, orders: 1, attendanceMonths: 1, sessions: 1, imports: 1 })
    expect(objectKeys(backup)).not.toEqual(expect.arrayContaining(['passwordHash', 'salt', 'digest']))

    const accounts = await prisma.maintenanceAccount.findMany({ orderBy: { position: 'asc' } })
    const orders = await prisma.maintenanceOrder.findMany({ orderBy: { position: 'asc' } })
    expect(accounts.map(({ id, position }) => ({ id, position }))).toEqual([
      { id: 'maintenance-person-1', position: 1n },
      { id: 'maintenance-person-2', position: 2n },
    ])
    expect(orders.map(({ id, position }) => ({ id, position }))).toEqual([
      { id: 'maintenance-order-1', position: 1n },
      { id: 'maintenance-order-2', position: 2n },
    ])
    expect(await prisma.maintenanceSession.count()).toBe(0)
    for (const { payload } of accounts) {
      const account = payload as Record<string, unknown>
      expect(account).not.toHaveProperty('salt')
      expect(account.mustChangePwd).toBe(false)
      expect(await credentials.verify('Aasd1234', String(account.passwordHash), null)).toBe(true)
    }

    const second = await repository.import(digest, prepared, {
      mode: 'replace',
      writeBackup: async () => undefined,
    })
    expect(second.status).toBe('replaced')
    expect(second.target).toEqual(result.target)
    expect(await prisma.maintenanceAccount.count()).toBe(2)
    expect(await prisma.maintenanceOrder.count()).toBe(2)
    expect(await prisma.maintenanceAttendance.count()).toBe(1)
  })
})
