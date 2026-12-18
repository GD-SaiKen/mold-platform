import { describe, expect, it } from 'vitest'
import type { Prisma } from '@/generated/prisma/client'
import type { MaintenanceRow } from './maintenance-snapshot'
import { projectionAnomalies } from './domain/order-projection'
import { writeSnapshot } from './maintenance.repository'

describe('快照验证标记', () => {
  it.each([
    { label: 'sites-only压铸', payload: { sites: ['压铸'] }, site: '压铸', allowed: true },
    { label: '多厂人员', payload: { sites: ['注塑', '压铸'] }, site: '压铸', allowed: true },
    { label: '显式范围排除site', payload: { site: '注塑', sites: ['压铸'], siteScopeExplicit: true }, site: '注塑', allowed: false },
    { label: '管理员默认双厂', payload: { admin: true }, site: '压铸', allowed: true },
    { label: '管理员显式范围', payload: { admin: true, site: '注塑', sites: ['压铸'], siteScopeExplicit: true }, site: '注塑', allowed: false },
  ])('历史人员厂区采用既有范围语义：$label', ({ payload, site, allowed }) => {
    const anomalies = projectionAnomalies({ id: 'row', site, repairerId: 'person' }, [{ id: 'person', payload }])
    expect(anomalies.length === 0).toBe(allowed)
  })
  it('共享日期结果和人员ID验证，不改变原始快照', async () => {
    let written: Record<string, unknown>[] = []
    const noop = async () => ({ count: 0 })
    const tx = { maintenanceAccount: { createMany: noop }, maintenanceAttendance: { createMany: noop },
      maintenanceImport: { create: noop }, $queryRaw: noop,
      maintenanceOrder: { createMany: async (args: { data: Record<string, unknown>[] }) => { written = args.data; return { count: written.length } } },
    } as unknown as Prisma.TransactionClient
    const users = [{ id: 'same', site: '注塑' }, { id: 'cross', site: '压铸' }]
    const repairs: MaintenanceRow[] = [
      { id: 'valid', repairerId: 'same' }, { id: 'unknown', repairerId: 'missing' },
      { id: 'cross', repairerId: 'cross' }, { id: 'nameonly', repairer: '同名', repairerId: '' },
      { id: 'bad-result', result: 'UNKNOWN' }, { id: 'old-ng', result: 'NG' },
    ]
    await writeSnapshot(tx, 'fixture', { users, repairs, attendance: {} })
    expect(written.map(row => row.backfilledAt !== null)).toEqual([true, false, false, true, false, false])
    expect(written.map(row => row.payload)).toEqual(repairs)
    expect(written[0]).toMatchObject({ site: '注塑', repairerId: 'same' })
  })
})
