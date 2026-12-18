import type { INestApplication } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import bcrypt from 'bcryptjs'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { AppModule } from '@/app.module'
import { PrismaService } from '@/common/prisma/prisma.service'
import { configureApp } from '@/configure-app'
import { MaintenanceRepository } from '@/modules/maintenance/maintenance.repository'
import { MaintenanceQueryRepository } from '@/modules/maintenance/persistence/maintenance-query.repository'

const url = process.env.TEST_DATABASE_URL
const prefix = 'maintenance-backfill-fixture-'
type Report = { cursor: bigint; differences: number; conflicts: string[]; anomalies: { id: string; field: string; raw: unknown }[]; incomplete: string[] }
type Backfill = { backfillPage(after: bigint, limit: number): Promise<Report> }

describe.skipIf(!url)('安全可重入维护回填', () => {
  let app: INestApplication
  let prisma: PrismaService
  let repository: Backfill
  let client: ReturnType<typeof request.agent>
  const accountId = prefix + 'person'
  async function cleanup() {
    await prisma.maintenanceOrder.deleteMany({ where: { id: { startsWith: prefix } } })
    await prisma.maintenanceIdentity.deleteMany({ where: { maintenanceAccountId: accountId } })
    await prisma.maintenanceIdentityBatch.deleteMany({ where: { id: prefix } })
    await prisma.maintenanceAccount.deleteMany({ where: { id: accountId } })
    await prisma.user.deleteMany({ where: { username: prefix } })
  }
  beforeAll(async () => {
    if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('需要隔离测试库')
    const testing = await Test.createTestingModule({ imports: [AppModule] }).compile()
    app = testing.createNestApplication(); configureApp(app); await app.init()
    prisma = app.get(PrismaService)
    repository = app.get(MaintenanceRepository) as unknown as Backfill
    await cleanup()
    const password = 'backfill-test-credential'
    const user = await prisma.user.create({ data: { username: prefix, displayName: '回填管理员', passwordHash: await bcrypt.hash(password, 4) } })
    await prisma.maintenanceAccount.create({ data: { id: accountId, payload: { id: accountId, name: '回填管理员', admin: true, site: '注塑' } } })
    await prisma.maintenanceIdentityBatch.create({ data: { id: prefix, approverId: user.id, digest: prefix, result: {} } })
    await prisma.maintenanceIdentity.create({ data: { maintenanceAccountId: accountId, userId: user.id, batchId: prefix, status: 'BOUND' } })
    client = request.agent(app.getHttpServer())
    await client.post('/api/maintenance/auth/login').set('Origin', 'http://localhost:5173').send({ username: prefix, password }).expect(200)
  })
  afterAll(async () => { vi.restoreAllMocks(); try { if (prisma) await cleanup() } finally { await app?.close() } })

  it('查重可在迁移前运行且无重复时返回空清单', async () => {
    expect(await app.get(MaintenanceRepository).duplicateOrderNumbers()).toEqual([])
  })

  it('验证标记切换详情列表聚合，同步空值而未回填仍读payload', async () => {
    const query = app.get(MaintenanceQueryRepository)
    const id = prefix + 'marker'
    await prisma.maintenanceOrder.create({ data: { id, site: '注塑', no: prefix + 'marker', moldNo: 'STRUCTURED', openDate: '2026-11-01', backfilledAt: new Date(),
      payload: { id, site: '注塑', no: prefix + 'marker', moldNo: 'PAYLOAD', openDate: '2026-10-01', partName: id } } })
    await prisma.$transaction(async tx => {
      expect(await query.detail(tx, '注塑', id)).toMatchObject({ moldNo: 'STRUCTURED', openDate: '2026-11-01' })
      expect((await query.page(tx, { site: '注塑', today: '2026-12-17', reporter: '' }, { q: id, limit: 10, offset: 0 })).repairs[0]).toMatchObject({ moldNo: 'STRUCTURED' })
      expect((await query.statsRows(tx, '注塑')).find(row => row.id === id)).toMatchObject({ moldNo: 'STRUCTURED' })
    })
    await prisma.maintenanceOrder.update({ where: { id }, data: { moldNo: null } })
    expect(await prisma.$transaction(tx => query.detail(tx, '注塑', id))).toMatchObject({ moldNo: '' })
    await prisma.maintenanceOrder.update({ where: { id }, data: { backfilledAt: null } })
    expect(await prisma.$transaction(tx => query.detail(tx, '注塑', id))).toMatchObject({ moldNo: 'PAYLOAD', openDate: '2026-10-01' })
  })

  it('legacyWinsDuringBackfill', async () => {
    const id = prefix + 'race'
    const row = await prisma.maintenanceOrder.create({ data: { id, payload: { id, no: prefix + 'race-no', partName: '旧值', openDate: '2026-12-01', log: [] } } })
    const originalMethod = prisma.maintenanceOrder.findMany
    const original = originalMethod.bind(prisma.maintenanceOrder)
    let raced = false
    const spy = vi.spyOn(prisma.maintenanceOrder, 'findMany')
    const coordinate = async (...args: Parameters<typeof original>) => {
      const rows = await original(...args)
      if (!raced && rows.some(item => item.id === id)) {
        raced = true
        await client.put('/api/maintenance/repairs/' + id).set('Origin', 'http://localhost:5173')
          .send({ version: 1, partName: '旧页新值', moldNo: 'NEW-MOLD' }).expect(200)
      }
      return rows
    }
    // 时序协调返回原查询结果；PrismaPromise 的类型标签不影响 await 语义。
    spy.mockImplementation(coordinate as unknown as typeof prisma.maintenanceOrder.findMany)
    try {
      const report = await repository.backfillPage(row.position - 1n, 200)
      expect(raced).toBe(true)
      const after = await prisma.maintenanceOrder.findUniqueOrThrow({ where: { id } })
      expect(after.version).toBe(2)
      expect(after.moldNo).toBe('NEW-MOLD')
      expect(after.payload).toMatchObject({ partName: '旧页新值', version: 2, log: [expect.objectContaining({ action: 'update' })] })
      expect(report.conflicts).toContain(id)
    } finally {
      spy.mockRestore()
      // Prisma delegate 是动态代理；descriptor 恢复不足以还原代理缓存的方法。
      prisma.maintenanceOrder.findMany = originalMethod
    }
  })

  it('重跑不生成业务日志或差异，空值有已验证标记', async () => {
    const id = prefix + 'empty'
    const row = await prisma.maintenanceOrder.create({ data: { id, payload: { id, no: '', moldNo: '', log: [{ by: '历史' }] } } })
    await repository.backfillPage(row.position - 1n, 200)
    const first = await prisma.maintenanceOrder.findUniqueOrThrow({ where: { id } })
    expect(first).toMatchObject({ site: '注塑', no: null, moldNo: null, version: 1 })
    expect(first.backfilledAt).not.toBeNull()
    const report = await repository.backfillPage(row.position - 1n, 200)
    expect(report.differences).toBe(0)
    expect(await prisma.maintenanceOrder.findUniqueOrThrow({ where: { id } })).toEqual(first)
  })

  it('异常日期保留原值并报告，不按同名绑定人员', async () => {
    const id = prefix + 'invalid'
    const row = await prisma.maintenanceOrder.create({ data: { id, payload: { id, openDate: '2026-02-30', repairer: '回填管理员', log: [] } } })
    const report = await repository.backfillPage(row.position - 1n, 200)
    expect(report.anomalies).toContainEqual({ id, field: 'openDate', raw: '2026-02-30' })
    const after = await prisma.maintenanceOrder.findUniqueOrThrow({ where: { id } })
    expect(after.payload).toMatchObject({ openDate: '2026-02-30', repairer: '回填管理员' })
    expect(after.repairerId).toBeNull()
    expect(after.backfilledAt).toBeNull()
    expect(report.incomplete).toContain(id)
    expect(report.cursor).toBeGreaterThanOrEqual(row.position)
  })

  it('非法结果和缺试模的历史NG只报告不验证，不重开历史', async () => {
    for (const [suffix, result] of [['result', 'UNKNOWN'], ['ng', 'NG']] as const) {
      const id = prefix + suffix
      const row = await prisma.maintenanceOrder.create({ data: { id, payload: { id, result, log: [] } } })
      const report = await repository.backfillPage(row.position - 1n, 200)
      expect(report.anomalies).toContainEqual({ id, field: 'result', raw: result })
      expect(report.incomplete).toContain(id)
      const after = await prisma.maintenanceOrder.findUniqueOrThrow({ where: { id } })
      expect(after.backfilledAt).toBeNull()
      expect(after.payload).toEqual({ id, result, log: [] })
    }
  })

  it('未知或跨厂非空人员ID不验证，姓名或空ID仍可验证', async () => {
    const crossId = prefix + 'cross-person'
    await prisma.maintenanceAccount.create({ data: { id: crossId, payload: { id: crossId, site: '压铸', name: '同名' } } })
    try {
      for (const [suffix, repairerId] of [['missing', prefix + 'missing-person'], ['cross', crossId], ['nameonly', ''], ['valid', accountId]] as const) {
        const id = prefix + suffix
        const row = await prisma.maintenanceOrder.create({ data: { id, payload: { id, repairer: '同名', repairerId, log: [] } } })
        const report = await repository.backfillPage(row.position - 1n, 200)
        const after = await prisma.maintenanceOrder.findUniqueOrThrow({ where: { id } })
        if (repairerId && repairerId !== accountId) {
          expect(report.anomalies).toContainEqual({ id, field: 'repairerId', raw: repairerId })
          expect(after.backfilledAt).toBeNull()
        } else expect(after.backfilledAt).not.toBeNull()
        expect(after.payload).toEqual({ id, repairer: '同名', repairerId, log: [] })
      }
    } finally { await prisma.maintenanceAccount.delete({ where: { id: crossId } }) }
  })

  it('新规则识别已标记异常时只撤销marker，保留历史与版本', async () => {
    const id = prefix + 'revoke-marker'
    const payload = { id, result: 'UNKNOWN', repairerId: prefix + 'missing-person', log: [{ action: '历史' }] }
    const row = await prisma.maintenanceOrder.create({ data: { id, payload, result: 'UNKNOWN', repairerId: prefix + 'missing-person', backfilledAt: new Date() } })
    const report = await repository.backfillPage(row.position - 1n, 200)
    expect(report.incomplete).toContain(id)
    const after = await prisma.maintenanceOrder.findUniqueOrThrow({ where: { id } })
    expect(after.backfilledAt).toBeNull()
    expect(after.version).toBe(row.version)
    expect(after.payload).toEqual(payload)
  })

  it('撤销marker遇到新version修正时重读，不撤销新marker', async () => {
    const id = prefix + 'revoke-race'
    const row = await prisma.maintenanceOrder.create({ data: { id, payload: { id, result: 'UNKNOWN', log: [] }, result: 'UNKNOWN', backfilledAt: new Date() } })
    const originalMethod = prisma.maintenanceOrder.findMany
    const original = originalMethod.bind(prisma.maintenanceOrder)
    const spy = vi.spyOn(prisma.maintenanceOrder, 'findMany')
    let raced = false
    const coordinate = async (...args: Parameters<typeof original>) => {
      const rows = await original(...args)
      if (!raced && rows.some(item => item.id === id)) {
        raced = true
        await prisma.maintenanceOrder.update({ where: { id }, data: { version: 2, result: null, payload: { id, result: '', log: [{ action: '显式修正' }] }, backfilledAt: new Date() } })
      }
      return rows
    }
    spy.mockImplementation(coordinate as unknown as typeof prisma.maintenanceOrder.findMany)
    try {
      const report = await repository.backfillPage(row.position - 1n, 200)
      expect(raced).toBe(true)
      expect(report.conflicts).toContain(id)
      const after = await prisma.maintenanceOrder.findUniqueOrThrow({ where: { id } })
      expect(after.backfilledAt).not.toBeNull()
      expect(after.version).toBe(2)
      expect(after.payload).toMatchObject({ result: '', log: [{ action: '显式修正' }] })
      expect(report.incomplete).not.toContain(id)
    } finally { spy.mockRestore(); prisma.maintenanceOrder.findMany = originalMethod }
  })

  it('兼容索引阻断未回填同厂重复，跨厂同号和多空号允许，软删保留编号', async () => {
    const no = prefix + 'unique'
    const create = (suffix: string, site: string, number: string | null, deletedAt: Date | null = null) => prisma.maintenanceOrder.create({ data: {
      id: prefix + suffix, payload: { id: prefix + suffix, site, no: number }, deletedAt,
    } })
    await create('unique-a', '', no, new Date())
    await expect(create('unique-b', '注塑', no)).rejects.toThrow()
    await create('unique-c', '压铸', no)
    await create('blank-a', '注塑', '')
    await create('blank-b', '注塑', null)
    await create('blank-c', '注塑', '   ')
    expect(await prisma.maintenanceOrder.count({ where: { id: { in: ['blank-a', 'blank-b', 'blank-c'].map(s => prefix + s) } } })).toBe(3)
  })
})
