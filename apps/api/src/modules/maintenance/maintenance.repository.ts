import { Injectable } from '@nestjs/common'
import type { AuthoritativeBackupWriter } from '@/common/import/import-artifacts'
import { PrismaService } from '@/common/prisma/prisma.service'
import { Prisma } from '@/generated/prisma/client'
import { lockMaintenance } from '@/modules/maintenance/persistence/maintenance-identity.repository'
import {
  collectMaintenanceReplacementBackup,
  reconcileMaintenance,
  type MaintenanceReplacementBackup,
} from './maintenance-replacement'
import type { MaintenanceRow, MaintenanceSnapshot } from './maintenance-snapshot'

type Session = { userId: string; createdAt: number }

export type MaintenanceState = MaintenanceSnapshot & { sessions: Record<string, Session>; retired: string[] }

export type MaintenanceImportOptions =
  | { mode: 'apply' }
  | { mode: 'replace'; writeBackup: AuthoritativeBackupWriter<MaintenanceReplacementBackup> }

export type MaintenanceImportResult = {
  status: 'imported' | 'already-imported' | 'replaced'
  target: ReturnType<typeof reconcileMaintenance>
  previous?: MaintenanceReplacementBackup['counts']
  cleared?: Record<string, number>
}

const sessionMaxAge = 8 * 60 * 60 * 1000
@Injectable()
export class MaintenanceRepository {
  constructor(private readonly prisma: PrismaService) {}

  async read(tx: Prisma.TransactionClient, digest: string, includeRepairs: boolean, includeAttendance: boolean,
    includeCredentials: boolean): Promise<MaintenanceState> {
    const [accounts, orders, attendance, session, identities] = await Promise.all([
      includeCredentials
        ? tx.maintenanceAccount.findMany({ orderBy: { position: 'asc' }, select: { payload: true } })
        : tx.$queryRaw<{ payload: MaintenanceRow }[]>`
          SELECT payload - 'passwordHash' - 'salt' AS payload FROM maintenance_accounts ORDER BY position`,
      includeRepairs
        ? tx.maintenanceOrder.findMany({ where: { deletedAt: null }, orderBy: { position: 'asc' } })
        : [],
      includeAttendance ? tx.maintenanceAttendance.findMany() : [],
      digest ? tx.maintenanceSession.findFirst({ where: { digest, expiresAt: { gt: new Date() }, user: { identity: null } } }) : null,
      includeCredentials ? tx.maintenanceIdentity.findMany({ select: { maintenanceAccountId: true } }) : [],
    ])
    return {
      users: accounts.map(({ payload }) => payload as MaintenanceRow),
      repairs: orders.map(({ payload }) => payload as MaintenanceRow),
      attendance: Object.fromEntries(attendance.map(({ month, payload }) => [month, payload])) as MaintenanceState['attendance'],
      sessions: session ? { [session.digest]: { userId: session.userId, createdAt: session.createdAt.getTime() } } : {},
      retired: identities.map(row => row.maintenanceAccountId),
    }
  }

  async run<T>(writing: boolean, work: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.prisma.$transaction(async (tx) => {
      if (writing) await lockMaintenance(tx)
      return work(tx)
    }, { isolationLevel: writing ? 'ReadCommitted' : 'RepeatableRead', timeout: 15000 })
  }

  async save(tx: Prisma.TransactionClient, before: MaintenanceState, after: MaintenanceState, revocations: Set<string>) {
    for (const payload of changedRows(before.users, after.users)) {
      await tx.maintenanceAccount.upsert({
        where: { id: payload.id }, update: { payload }, create: { id: payload.id, payload },
      })
    }
    for (const payload of changedRows(before.repairs, after.repairs)) {
      await tx.maintenanceOrder.upsert({
        where: { id: payload.id }, update: { payload }, create: { id: payload.id, payload },
      })
    }
    const deletedOrders = missingKeys(before.repairs.map(({ id }) => id), after.repairs.map(({ id }) => id))
    if (deletedOrders.length) {
      await tx.maintenanceOrder.updateMany({ where: { id: { in: deletedOrders } }, data: { deletedAt: new Date() } })
    }
    for (const [month, payload] of Object.entries(after.attendance)) {
      if (JSON.stringify(payload) === JSON.stringify(before.attendance[month])) continue
      await tx.maintenanceAttendance.upsert({ where: { month }, create: { month, payload }, update: { payload } })
    }
    const clearedMonths = missingKeys(Object.keys(before.attendance), Object.keys(after.attendance))
    if (clearedMonths.length) await tx.maintenanceAttendance.deleteMany({ where: { month: { in: clearedMonths } } })

    const removedSessions = missingKeys(Object.keys(before.sessions), Object.keys(after.sessions))
    const nextSessions = Object.entries(after.sessions).filter(([digest]) => !before.sessions[digest])
    if (removedSessions.length || revocations.size || nextSessions.length) {
      await tx.maintenanceSession.deleteMany({ where: { OR: [
        { digest: { in: removedSessions } },
        { userId: { in: [...revocations] } },
        { expiresAt: { lte: new Date() } },
      ] } })
    }
    if (nextSessions.length) {
      await tx.maintenanceSession.createMany({ data: nextSessions.map(([digest, session]) => ({
        digest, userId: session.userId, createdAt: new Date(session.createdAt),
        expiresAt: new Date(session.createdAt + sessionMaxAge),
      })) })
    }
  }

async import(
    digest: string,
    data: MaintenanceSnapshot,
    options: MaintenanceImportOptions = { mode: 'apply' },
  ): Promise<MaintenanceImportResult> {
    const expected = reconcileMaintenance(data)
    return this.prisma.$transaction(async (tx) => {
      await lockMaintenance(tx)
      if (options.mode === 'apply') {
        if (await tx.maintenanceImport.findUnique({ where: { digest } })) {
          return { status: 'already-imported', target: expected }
        }
        const counts = await Promise.all([
          tx.maintenanceAccount.count(), tx.maintenanceOrder.count(), tx.maintenanceAttendance.count(),
        ])
        if (counts.some(Boolean)) throw new Error('维护平台已有数据，请用空库导入新快照')
        await writeSnapshot(tx, digest, data)
        const target = await reconcileStoredMaintenance(tx)
        if (JSON.stringify(expected) !== JSON.stringify(target)) throw new Error('维护平台导入后对账不一致，事务已回滚')
        return { status: 'imported', target }
      }

      if (await tx.maintenanceIdentity.findFirst({ select: { maintenanceAccountId: true } })) {
        throw new Error('维护账号已进入统一凭据切换，禁止全量替换快照')
      }
      const backup = await collectMaintenanceReplacementBackup(tx)
      await options.writeBackup(backup)
      const cleared = {
        sessions: (await tx.maintenanceSession.deleteMany()).count,
        imports: (await tx.maintenanceImport.deleteMany()).count,
        attendanceMonths: (await tx.maintenanceAttendance.deleteMany()).count,
        orders: (await tx.maintenanceOrder.deleteMany()).count,
        accounts: (await tx.maintenanceAccount.deleteMany()).count,
      }
      await writeSnapshot(tx, digest, data)
      const target = await reconcileStoredMaintenance(tx)
      if (JSON.stringify(expected) !== JSON.stringify(target)) throw new Error('维护平台导入后对账不一致，事务已回滚')
      return { status: 'replaced', previous: backup.counts, cleared, target }
    }, { isolationLevel: 'ReadCommitted', timeout: 120_000, maxWait: 10_000 })
  }
}

async function writeSnapshot(tx: Prisma.TransactionClient, digest: string, data: MaintenanceSnapshot) {
  await tx.maintenanceAccount.createMany({
    data: data.users.map((payload, position) => ({ id: payload.id, payload, position: BigInt(position + 1) })),
  })
  await tx.maintenanceOrder.createMany({
    data: data.repairs.map((payload, position) => ({ id: payload.id, payload, position: BigInt(position + 1) })),
  })
  await tx.$queryRaw`SELECT setval(pg_get_serial_sequence('maintenance_accounts', 'position'),
    GREATEST(${data.users.length}::bigint, 1), ${data.users.length > 0})::text`
  await tx.$queryRaw`SELECT setval(pg_get_serial_sequence('maintenance_orders', 'position'),
    GREATEST(${data.repairs.length}::bigint, 1), ${data.repairs.length > 0})::text`
  await tx.maintenanceAttendance.createMany({
    data: Object.entries(data.attendance).map(([month, payload]) => ({ month, payload })),
  })
  await tx.maintenanceImport.create({ data: { digest } })
}

async function reconcileStoredMaintenance(tx: Prisma.TransactionClient) {
  const [accounts, orders, attendance] = await Promise.all([
    tx.maintenanceAccount.findMany({ orderBy: { position: 'asc' } }),
    tx.maintenanceOrder.findMany({ where: { deletedAt: null }, orderBy: { position: 'asc' } }),
    tx.maintenanceAttendance.findMany(),
  ])
  return reconcileMaintenance({
    users: accounts.map(({ payload }) => payload as MaintenanceRow),
    repairs: orders.map(({ payload }) => payload as MaintenanceRow),
    attendance: Object.fromEntries(attendance.map(({ month, payload }) => [month, payload])) as MaintenanceSnapshot['attendance'],
  })
}
function changedRows(before: MaintenanceRow[], after: MaintenanceRow[]) {
  const previous = new Map(before.map((row) => [row.id, row]))
  return after.filter((row) => JSON.stringify(previous.get(row.id)) !== JSON.stringify(row))
}

function missingKeys(before: string[], after: string[]) {
  const keys = new Set(after)
  return before.filter((key) => !keys.has(key))
}
