import { resolve } from 'node:path'
import { PrismaPg } from '@prisma/adapter-pg'
import { afterAll, expect, it } from 'vitest'
import { PrismaClient } from '@/generated/prisma/client'
import { importLegacy } from '@/legacy-import/legacy-import.service'
import { readLegacySnapshot } from '@/legacy-import/legacy-snapshot'

const url = process.env.LEGACY_TEST_DATABASE_URL
const prisma = url && /_legacy_test$/.test(new URL(url).pathname) ? new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) }) : null
const id = 'legacy-order-test'
let digest: string | undefined

afterAll(async () => {
  if (!prisma || !digest) return
  await prisma.auditLog.deleteMany({ where: { entityId: id, action: 'legacy' } })
  await prisma.repairOrder.deleteMany({ where: { id } })
  await prisma.user.deleteMany({ where: { id: 'legacy-person-test' } })
  await prisma.repairMonthlySequence.deleteMany({ where: { month: '2026-12', value: 9 } })
  await prisma.legacyAnomaly.deleteMany({ where: { digest } })
  await prisma.legacyIdMap.deleteMany({ where: { digest } })
  await prisma.legacyImportBatch.deleteMany({ where: { digest } })
  await prisma.$disconnect()
})

it.skipIf(!url)('imports and replays without duplicates or legacy sessions, and archives raw dates', async () => {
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
  digest = snapshot.digest
  expect((await importLegacy(prisma, input)).status).toBe('already-applied')
  expect(await prisma.repairOrder.count()).toBe(1)
  expect(await prisma.session.count()).toBe(0)
  expect(await prisma.auditLog.count({ where: { entityId: id } })).toBe(1)
  expect(await prisma.repairOrder.findUnique({ where: { id } })).toMatchObject({ reqDate: null, repairerId: 'legacy-person-test' })
  const anomaly = await prisma.legacyAnomaly.findFirst({ where: { digest, field: 'reqDate' } })
  expect(anomaly?.raw).toBe('2026-02-30')
})
