import type { Prisma } from '@/generated/prisma/client'
import type { CredentialService } from '@/modules/auth/credential.service'
import type { MaintenanceRow, MaintenanceSnapshot } from './maintenance-snapshot'

export interface MaintenanceReplacementBackup {
  capturedAt: string
  counts: {
    accounts: number
    orders: number
    attendanceMonths: number
    sessions: number
    imports: number
  }
  accounts: Array<{ id: string; position: bigint; payload: MaintenanceRow }>
  orders: Awaited<ReturnType<Prisma.TransactionClient['maintenanceOrder']['findMany']>>
  attendance: Awaited<ReturnType<Prisma.TransactionClient['maintenanceAttendance']['findMany']>>
}

export async function prepareMaintenanceReplacement(
  data: MaintenanceSnapshot,
  password: string,
  credentials: CredentialService,
): Promise<MaintenanceSnapshot> {
  const users: MaintenanceRow[] = []
  for (const account of data.users) {
    const { salt: _salt, passwordHash: _passwordHash, ...businessFields } = account
    users.push({
      ...businessFields,
      passwordHash: await credentials.hashNew(password),
      mustChangePwd: false,
    })
  }
  return { users, repairs: data.repairs, attendance: data.attendance }
}

export function reconcileMaintenance(data: MaintenanceSnapshot) {
  return {
    users: data.users.length,
    repairs: data.repairs.length,
    attendanceMonths: Object.keys(data.attendance).length,
    logs: data.repairs.reduce((total, repair) => total + (Array.isArray(repair.log) ? repair.log.length : 0), 0),
  }
}

export async function collectMaintenanceReplacementBackup(
  tx: Prisma.TransactionClient,
): Promise<MaintenanceReplacementBackup> {
  const storedAccounts = await tx.maintenanceAccount.findMany({ orderBy: { position: 'asc' } })
  const orders = await tx.maintenanceOrder.findMany({ orderBy: { position: 'asc' } })
  const attendance = await tx.maintenanceAttendance.findMany({ orderBy: { month: 'asc' } })
  const sessions = await tx.maintenanceSession.count()
  const imports = await tx.maintenanceImport.count()
  const accounts = storedAccounts.map(({ id, position, payload }) => {
    const { passwordHash: _passwordHash, salt: _salt, ...sanitized } = payload as MaintenanceRow
    return { id, position, payload: sanitized }
  })
  return {
    capturedAt: new Date().toISOString(),
    counts: {
      accounts: accounts.length,
      orders: orders.length,
      attendanceMonths: attendance.length,
      sessions,
      imports,
    },
    accounts,
    orders,
    attendance,
  }
}
