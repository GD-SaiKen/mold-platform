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
import { effectiveNoSql, effectiveSiteSql, projectOrder, projectedRow, projectionAnomalies, projectionFields } from './domain/order-projection'

export type BackfillReport = { cursor: bigint; differences: number; conflicts: string[]; anomalies: ReturnType<typeof projectionAnomalies>; incomplete: string[] }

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

  async duplicateOrderNumbers() {
    return this.prisma.$queryRaw<{ site: string; no: string; rows: unknown }[]>`SELECT effective_site AS site,
      effective_no AS no, jsonb_agg(jsonb_build_object('id', id, 'version', version, 'payload', payload, 'deletedAt', deleted_at)) AS rows
      FROM (SELECT id, version, payload, deleted_at, ${effectiveSiteSql} AS effective_site, ${effectiveNoSql} AS effective_no
        FROM maintenance_orders) source
      WHERE effective_no IS NOT NULL GROUP BY effective_site, effective_no HAVING count(*) > 1`
  }

  async backfillPage(after: bigint, limit: number): Promise<BackfillReport> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new Error('回填批次须为1至200')
    const rows = await this.prisma.maintenanceOrder.findMany({ where: { position: { gt: after } }, orderBy: { position: 'asc' }, take: limit })
    const accounts = await this.prisma.maintenanceAccount.findMany({ select: { id: true, payload: true } })
    const report: BackfillReport = { cursor: after, differences: 0, conflicts: [], anomalies: [], incomplete: [] }
    for (const initial of rows) {
      let stored = initial
      let completed = false
      for (let attempt = 0; attempt < 3; attempt++) {
        const payload = stored.payload as MaintenanceRow
        const anomalies = projectionAnomalies(payload, accounts)
        if (anomalies.length) {
          if (!stored.backfilledAt) { report.anomalies.push(...anomalies); break }
          const revoked = await this.prisma.maintenanceOrder.updateMany({ where: { id: stored.id, version: stored.version }, data: { backfilledAt: null } })
          if (revoked.count === 1) { report.differences++; report.anomalies.push(...anomalies); break }
          if (!report.conflicts.includes(stored.id)) report.conflicts.push(stored.id)
          const latest = await this.prisma.maintenanceOrder.findUnique({ where: { id: stored.id } })
          if (!latest) break
          stored = latest
          continue
        }
        const projection = projectOrder(payload)
        if (stored.backfilledAt && projectionFields.every(field => stored[field] === projection[field])) { completed = true; break }
        const changed = await this.prisma.maintenanceOrder.updateMany({ where: { id: stored.id, version: stored.version }, data: { ...projection, backfilledAt: new Date() } })
        if (changed.count === 1) { report.differences++; completed = true; break }
        if (!report.conflicts.includes(stored.id)) report.conflicts.push(stored.id)
        const latest = await this.prisma.maintenanceOrder.findUnique({ where: { id: stored.id } })
        if (!latest) break
        stored = latest
      }
      if (!completed) report.incomplete.push(initial.id)
      report.cursor = initial.position
    }
    return report
  }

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
      repairs: orders.map(projectedRow),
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
    if (JSON.stringify(before.repairs) !== JSON.stringify(after.repairs)) throw new Error('工单必须通过按单命令写入')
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

export async function writeSnapshot(tx: Prisma.TransactionClient, digest: string, data: MaintenanceSnapshot) {
  await tx.maintenanceAccount.createMany({
    data: data.users.map((payload, position) => ({ id: payload.id, payload, position: BigInt(position + 1) })),
  })
  await tx.maintenanceOrder.createMany({
    data: data.repairs.map((payload, position) => ({ id: payload.id, payload, position: BigInt(position + 1),
      ...projectOrder(payload), backfilledAt: projectionAnomalies(payload, data.users.map(user => ({ id: user.id, payload: user }))).length ? null : new Date() })),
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
