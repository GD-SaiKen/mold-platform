import { resolve } from 'node:path'
import { PrismaPg } from '@prisma/adapter-pg'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { PrismaClient } from '@/generated/prisma/client'
import { importLegacy } from '@/legacy-import/legacy-import.service'
import type { LegacyReplacementBackup } from '@/legacy-import/legacy-replacement'
import { readLegacySnapshot } from '@/legacy-import/legacy-snapshot'
import { CredentialService } from '@/modules/auth/credential.service'

const url = process.env.LEGACY_TEST_DATABASE_URL
const prisma = url && /_legacy_test$/.test(new URL(url).pathname)
  ? new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) })
  : null

async function resetMainPlatform() {
  if (!prisma) return
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      agent_notifications, agent_mold_watches, agent_write_proposals,
      mold_stage_completion_events, mcp_identities, sessions, audit_logs,
      mold_assignments, mold_stages, repair_orders, repair_monthly_sequences,
      molds, users, legacy_id_maps, legacy_anomalies, legacy_import_batches
    RESTART IDENTITY CASCADE
  `)
}

async function seedWrongTarget() {
  if (!prisma) throw new Error('LEGACY_TEST_DATABASE_URL must identify a dedicated *_legacy_test database')
  await prisma.user.create({ data: {
    id: 'wrong-user', username: 'wrong-user', displayName: '错误账号', passwordHash: 'not-a-real-hash',
  } })
  await prisma.session.create({ data: {
    digest: 'wrong-session', userId: 'wrong-user', expiresAt: new Date('2027-01-01T00:00:00Z'),
  } })
  await prisma.mcpIdentity.create({ data: { issuer: 'test', subject: 'wrong-user', userId: 'wrong-user' } })
  await prisma.mold.create({ data: { id: 'wrong-mold', code: 'WRONG-MOLD', species: '错误模具' } })
  await prisma.agentWriteProposal.create({ data: {
    ownerId: 'wrong-user', moldId: 'wrong-mold', moldCode: 'WRONG-MOLD', stageCode: 'S10', stageName: '错误工序',
    stageVersion: 1, changes: {}, expiresAt: new Date('2027-01-01T00:00:00Z'),
  } })
  const watch = await prisma.agentMoldWatch.create({ data: {
    userId: 'wrong-user', moldId: 'wrong-mold', moldCode: 'WRONG-MOLD', stageCode: 'S10', stageName: '错误工序',
    stageVersion: 1, expiresAt: new Date('2027-01-01T00:00:00Z'),
  } })
  await prisma.agentNotification.create({ data: {
    watchId: watch.id, userId: 'wrong-user', moldId: 'wrong-mold', moldCode: 'WRONG-MOLD', stageCode: 'S10',
    stageName: '错误工序', completeDate: '2026-12-01', occurredAt: new Date('2026-12-01T00:00:00Z'),
  } })
  await prisma.moldStageCompletionEvent.create({ data: {
    moldId: 'wrong-mold', stageCode: 'S10', stageVersion: 1, completeDate: '2026-12-01',
  } })
  await prisma.auditLog.create({ data: {
    entity: 'mold', entityId: 'wrong-mold', action: 'wrong', actorName: '错误账号', changes: {},
  } })
}

function objectKeys(value: unknown): string[] {
  if (!value || typeof value !== 'object') return []
  if (Array.isArray(value)) return value.flatMap(objectKeys)
  return Object.entries(value).flatMap(([key, child]) => [key, ...objectKeys(child)])
}

beforeEach(resetMainPlatform)
afterAll(async () => {
  await resetMainPlatform()
  await prisma?.$disconnect()
})

describe.skipIf(!url)('legacy import', () => {
  it('imports an empty target and replays without duplicates or legacy sessions', async () => {
    if (!prisma) throw new Error('LEGACY_TEST_DATABASE_URL must identify a dedicated *_legacy_test database')
    const snapshot = await readLegacySnapshot(resolve('test/fixtures/legacy-synthetic.json'))
    const input = { ...snapshot, asOf: '2026-12-11', mode: 'apply' as const }
    const invalid = { ...input, snapshot: { ...snapshot.snapshot, repairs: [...snapshot.snapshot.repairs, ...snapshot.snapshot.repairs] } }
    expect((await importLegacy(prisma, invalid)).status).toBe('blocked')
    expect(await prisma.repairOrder.count()).toBe(0)
    expect((await importLegacy(prisma, { ...input, mode: 'check' })).status).toBe('checked')
    expect(await prisma.legacyImportBatch.count()).toBe(0)
    const result = await importLegacy(prisma, input)
    expect(result.status).toBe('applied')
    expect((await importLegacy(prisma, input)).status).toBe('already-applied')
    expect(await prisma.repairOrder.count()).toBe(1)
    expect(await prisma.session.count()).toBe(0)
    expect(await prisma.auditLog.count({ where: { entityId: 'legacy-order-test' } })).toBe(1)
    expect(await prisma.repairOrder.findUnique({ where: { id: 'legacy-order-test' } }))
      .toMatchObject({ reqDate: null, repairerId: 'legacy-person-test' })
    const anomaly = await prisma.legacyAnomaly.findFirst({ where: { digest: snapshot.digest, field: 'reqDate' } })
    expect(anomaly?.raw).toBe('2026-02-30')
  })

  it('does not mutate a populated target without replacement options', async () => {
    if (!prisma) throw new Error('LEGACY_TEST_DATABASE_URL must identify a dedicated *_legacy_test database')
    await seedWrongTarget()
    const snapshot = await readLegacySnapshot(resolve('test/fixtures/legacy-synthetic.json'))

    await expect(importLegacy(prisma, {
      ...snapshot, asOf: '2026-12-14', mode: 'replace',
    })).rejects.toThrow('replace 模式需要替换配置')
    expect(await prisma.user.findUnique({ where: { id: 'wrong-user' } })).not.toBeNull()
  })

  it('rolls back when the pre-replacement backup cannot be written', async () => {
    if (!prisma) throw new Error('LEGACY_TEST_DATABASE_URL must identify a dedicated *_legacy_test database')
    await seedWrongTarget()
    const snapshot = await readLegacySnapshot(resolve('test/fixtures/legacy-synthetic.json'))

    await expect(importLegacy(prisma, {
      ...snapshot,
      asOf: '2026-12-14',
      mode: 'replace',
      replacement: { password: 'Aasd1234', writeBackup: async () => { throw new Error('backup failed') } },
    })).rejects.toThrow('backup failed')
    expect(await prisma.user.findUnique({ where: { id: 'wrong-user' } })).not.toBeNull()
    expect(await prisma.session.count()).toBe(1)
  })

  it('authoritatively replaces data, sanitizes backup, resets credentials and is repeatable', async () => {
    if (!prisma) throw new Error('LEGACY_TEST_DATABASE_URL must identify a dedicated *_legacy_test database')
    await seedWrongTarget()
    const snapshot = await readLegacySnapshot(resolve('test/fixtures/legacy-synthetic.json'))
    let backup: LegacyReplacementBackup | undefined
    const input = {
      ...snapshot,
      asOf: '2026-12-14',
      mode: 'replace' as const,
      replacement: {
        password: 'Aasd1234',
        writeBackup: async (value: LegacyReplacementBackup) => { backup = value },
      },
    }

    const result = await importLegacy(prisma, input)
    expect(result.status).toBe('replaced')
    if (result.status !== 'replaced') throw new Error('expected replacement result')
    expect(backup?.counts).toMatchObject({ users: 1, sessions: 1, auditLogs: 1, agentNotifications: 1 })
    expect(backup?.users).toEqual([expect.objectContaining({ id: 'wrong-user', username: 'wrong-user' })])
    expect(objectKeys(backup)).not.toEqual(expect.arrayContaining(['passwordHash', 'legacySalt', 'digest']))

    expect(await prisma.user.findMany({ select: { id: true } })).toEqual([{ id: 'legacy-person-test' }])
    expect(await prisma.repairOrder.count()).toBe(1)
    expect(await prisma.session.count()).toBe(0)
    expect(await prisma.auditLog.count({ where: { action: 'wrong' } })).toBe(0)
    expect(await prisma.agentNotification.count()).toBe(0)
    expect(await prisma.agentMoldWatch.count()).toBe(0)
    expect(await prisma.agentWriteProposal.count()).toBe(0)
    expect(await prisma.moldStageCompletionEvent.count()).toBe(0)
    expect(await prisma.mcpIdentity.count()).toBe(0)

    const user = await prisma.user.findUniqueOrThrow({ where: { id: 'legacy-person-test' } })
    expect(user.legacySalt).toBeNull()
    expect(user.mustChangePassword).toBe(false)
    expect(await new CredentialService().verify('Aasd1234', user.passwordHash, user.legacySalt)).toBe(true)

    const second = await importLegacy(prisma, {
      ...input,
      replacement: { ...input.replacement, writeBackup: async () => undefined },
    })
    expect(second.status).toBe('replaced')
    if (second.status !== 'replaced') throw new Error('expected replacement result')
    expect(second.target).toEqual(result.target)
    expect(await prisma.user.count()).toBe(1)
    expect(await prisma.repairOrder.count()).toBe(1)
  })
})
