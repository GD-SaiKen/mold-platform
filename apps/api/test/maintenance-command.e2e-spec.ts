import type { INestApplication } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import bcrypt from 'bcryptjs'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AppModule } from '@/app.module'
import { PrismaService } from '@/common/prisma/prisma.service'
import { configureApp } from '@/configure-app'

const url = process.env.TEST_DATABASE_URL
const prefix = 'maintenance-command-fixture-'
const accountId = prefix + 'personnel'
const username = prefix + 'user'
const batchId = prefix + 'batch'
const orderId = prefix + 'order'
const origin = 'http://localhost:5173'
const password = 'test-maintenance-credential'

describe.skipIf(!url)('统一维护写入', () => {
  let app: INestApplication
  let prisma: PrismaService
  let client: ReturnType<typeof request.agent>
  const createdIds: string[] = []
  async function cleanup() {
    await prisma.maintenanceOrder.deleteMany({ where: { OR: [{ id: { startsWith: prefix } }, { id: { in: createdIds } }] } })
    await prisma.maintenanceIdentity.deleteMany({ where: { maintenanceAccountId: accountId } })
    await prisma.maintenanceIdentityBatch.deleteMany({ where: { id: batchId } })
    await prisma.maintenanceAccount.deleteMany({ where: { id: accountId } })
    await prisma.user.deleteMany({ where: { username } })
  }
  beforeAll(async () => {
    if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('需要隔离测试库')
    const testing = await Test.createTestingModule({ imports: [AppModule] }).compile()
    app = testing.createNestApplication()
    configureApp(app)
    await app.init()
    prisma = app.get(PrismaService)
    await cleanup()
    const user = await prisma.user.create({ data: { username, displayName: '命令夹具', passwordHash: await bcrypt.hash(password, 4) } })
    await prisma.maintenanceAccount.create({ data: { id: accountId, payload: { id: accountId, name: '命令夹具', admin: true, site: '注塑', dept: '测试' } } })
    await prisma.maintenanceIdentityBatch.create({ data: { id: batchId, approverId: user.id, digest: batchId, result: {} } })
    await prisma.maintenanceIdentity.create({ data: { maintenanceAccountId: accountId, userId: user.id, batchId, status: 'BOUND' } })
    await prisma.maintenanceOrder.create({ data: { id: orderId, payload: { id: orderId, site: '注塑', partName: '并发测试', openDate: '2026-12-01', log: [] } } })
    client = request.agent(app.getHttpServer())
    await client.post('/api/maintenance/auth/login').set('Origin', origin).send({ username, password }).expect(200)
  })
  afterAll(async () => { try { if (prisma) await cleanup() } finally { await app?.close() } })

  it('raceTwoWriters', async () => {
    const detail = await client.get('/api/maintenance/repairs/' + orderId).expect(200)
    const version = detail.body.repair.version
    expect(version).toBe(1)
    const responses = await Promise.all([
      client.patch('/api/maintenance/v2/repairs/' + orderId).set('Origin', origin).send({ site: '注塑', version, remark: '新版' }),
      client.put('/api/maintenance/repairs/' + orderId).set('Origin', origin).send({ site: '注塑', version, remark: '旧版' }),
    ])
    expect(responses.map(result => result.status).sort()).toEqual([200, 409])
    const stored = await prisma.maintenanceOrder.findUniqueOrThrow({ where: { id: orderId } })
    const payload = stored.payload as { log: unknown[]; version: number }
    expect(payload.version).toBe(2)
    expect(payload.log).toHaveLength(1)
  })

  it('人员ID、重复接单、NG历史和软删', async () => {
    const created = await client.post('/api/maintenance/v2/repairs').set('Origin', origin)
      .send({ site: '注塑', partName: '人员关联测试', repairerId: accountId, confirmerId: accountId }).expect(response => {
        if (response.status !== 200) throw new Error(JSON.stringify(response.body))
      })
    const id = created.body.data.id
    createdIds.push(id)
    expect(id).toBeTypeOf('string')
    const current = await prisma.maintenanceOrder.findUniqueOrThrow({ where: { id } })
    const row = current.payload as Record<string, unknown>
    expect(row).toMatchObject({ reporterId: accountId, repairerId: accountId, confirmerId: accountId })
    await client.post('/api/maintenance/v2/repairs/' + id + '/claims').set('Origin', origin)
      .send({ site: '注塑', version: 1 }).expect(400)
    await client.patch('/api/maintenance/v2/repairs/' + id).set('Origin', origin)
      .send({ site: '注塑', version: 1, repairer: '历史展示姓名' }).expect(200)
    expect((await prisma.maintenanceOrder.findUniqueOrThrow({ where: { id } })).payload).toMatchObject({ repairerId: null, repairer: '历史展示姓名' })
    await client.patch('/api/maintenance/v2/repairs/' + id).set('Origin', origin)
      .send({ site: '注塑', version: 2, trialDate: '2026-12-17', result: 'NG' }).expect(200)
    await client.post('/api/maintenance/v2/repairs/' + id + '/claims').set('Origin', origin)
      .send({ site: '注塑', version: 3 }).expect(400)
    await client.delete('/api/maintenance/v2/repairs/' + id).set('Origin', origin)
      .send({ site: '注塑', version: 3 }).expect(200)
    const deleted = await prisma.maintenanceOrder.findUniqueOrThrow({ where: { id } })
    expect(deleted.deletedAt).not.toBeNull()
    expect(deleted.position).toBe(current.position)
    expect(deleted.payload).toMatchObject({ result: 'NG' })
    await client.get('/api/maintenance/v2/repairs/' + id).query({ site: '注塑' }).expect(404)
    await prisma.maintenanceOrder.delete({ where: { id } })
  })

  it('非法字段和日期原子回滚，旧缺version保持兼容', async () => {
    const before = await prisma.maintenanceOrder.findUniqueOrThrow({ where: { id: orderId } })
    const detail = await client.get('/api/maintenance/repairs/' + orderId).expect(200)
    const version = detail.body.repair.version
    await client.patch('/api/maintenance/v2/repairs/' + orderId).set('Origin', origin)
      .send({ site: '注塑', version, remark: '不可部分保存', status: '已结案' }).expect(400)
    await client.patch('/api/maintenance/v2/repairs/' + orderId).set('Origin', origin)
      .send({ site: '注塑', version, openDate: '2026-02-30' }).expect(400)
    expect(await prisma.maintenanceOrder.findUniqueOrThrow({ where: { id: orderId } })).toEqual(before)
    await client.patch('/api/maintenance/v2/repairs/' + orderId).set('Origin', origin).send({ remark: '缺版本' }).expect(400)
    await client.put('/api/maintenance/repairs/' + orderId).set('Origin', origin).send({ remark: '兼容旧页' }).expect(200)
  })

  it('跨厂隐藏、同源、所有动作版本与未知字段，软删编号保留', async () => {
    const created = await client.post('/api/maintenance/v2/repairs').set('Origin', origin)
      .send({ site: '注塑', no: prefix + 'reserved', partName: '安全动作' }).expect(200)
    const id = created.body.data.id
    createdIds.push(id)
    expect(created.body.data).toMatchObject({ id, version: 1, operation: 'create' })
    await client.patch('/api/maintenance/v2/repairs/' + id).set('Origin', origin)
      .send({ site: '压铸', version: 1, remark: '跨厂' }).expect(404)
    await client.patch('/api/maintenance/v2/repairs/' + id).set('Origin', 'http://evil.example')
      .send({ site: '注塑', version: 1, remark: '来源' }).expect(403)
    for (const endpoint of ['claims', 'urges', 'acceptances']) {
      await client.post('/api/maintenance/v2/repairs/' + id + '/' + endpoint).set('Origin', origin).send({ site: '注塑' }).expect(400)
    }
    await client.delete('/api/maintenance/v2/repairs/' + id).set('Origin', origin).send({ site: '注塑' }).expect(400)
    await client.post('/api/maintenance/repairs/' + id + '/claim').set('Origin', origin)
      .send({ site: '注塑', version: 1, status: '已结案' }).expect(400)
    await client.post('/api/maintenance/v2/repairs/' + id + '/claims').set('Origin', origin).send({ site: '注塑', version: 1 }).expect(200)
    expect((await prisma.maintenanceOrder.findUniqueOrThrow({ where: { id } })).payload).toMatchObject({ repairerId: accountId })
    await client.post('/api/maintenance/repairs/' + id + '/urge').set('Origin', origin)
      .send({ site: '注塑', version: 2, unexpected: 'x' }).expect(400)
    await client.post('/api/maintenance/v2/repairs/' + id + '/urges').set('Origin', origin).send({ site: '注塑', version: 2 }).expect(200)
    await client.patch('/api/maintenance/v2/repairs/' + id).set('Origin', origin)
      .send({ site: '注塑', version: 3, trialDate: '2026-12-17', result: 'OK' }).expect(200)
    await client.post('/api/maintenance/v2/repairs/' + id + '/acceptances').set('Origin', origin)
      .send({ site: '注塑', version: 4, result: '合格', remark: '验收' }).expect(200)
    await client.delete('/api/maintenance/v2/repairs/' + id).set('Origin', origin).send({ site: '注塑', version: 5 }).expect(200)
    await client.post('/api/maintenance/v2/repairs').set('Origin', origin)
      .send({ site: '注塑', no: prefix + 'reserved', partName: '不可重用' }).expect(400)
    expect((await prisma.maintenanceOrder.findUniqueOrThrow({ where: { id } })).version).toBe(6)
  })

  it('错误方法和缺ID不能选择或修改任何工单', async () => {
    const before = await prisma.maintenanceOrder.findMany({ orderBy: { id: 'asc' } })
    for (const method of ['put', 'delete'] as const) {
      const root = await client[method]('/api/maintenance/repairs').set('Origin', origin).send({ site: '注塑', remark: '不可写' })
      expect([404, 405]).toContain(root.status)
      for (const action of ['claim', 'urge', 'accept']) {
        const result = await client[method]('/api/maintenance/repairs/' + orderId + '/' + action).set('Origin', origin)
          .send({ site: '注塑', result: '合格' })
        expect([404, 405]).toContain(result.status)
      }
    }
    await client.post('/api/maintenance/repairs/' + orderId).set('Origin', origin).send({ site: '注塑' }).expect(405)
    expect(await prisma.maintenanceOrder.findMany({ orderBy: { id: 'asc' } })).toEqual(before)
  })

  it('V2详情保留命令审计身份与前后值', async () => {
    const stored = await prisma.maintenanceOrder.findUniqueOrThrow({ where: { id: orderId } })
    await client.patch('/api/maintenance/v2/repairs/' + orderId).set('Origin', origin)
      .send({ site: '注塑', version: stored.version, remark: '审计契约' }).expect(200)
    const detail = await client.get('/api/maintenance/v2/repairs/' + orderId).query({ site: '注塑' }).expect(200)
    expect(detail.body.data.log[0]).toMatchObject({ actorId: accountId, action: 'update',
      changes: expect.arrayContaining([{ field: 'remark', from: '兼容旧页', to: '审计契约' }]) })
  })

  it('同名不同ID不获得本人权限，普通角色不能改派或伪造报修身份', async () => {
    const account = await prisma.maintenanceAccount.findUniqueOrThrow({ where: { id: accountId } })
    const id = prefix + 'same-name'
    await prisma.maintenanceOrder.create({ data: { id, payload: {
      id, site: '注塑', partName: '同名身份', reporter: '命令夹具', reporterId: prefix + 'other',
      repairer: '命令夹具', repairerId: prefix + 'other', dept: '其他部门', openDate: '2026-12-01', log: [],
    } } })
    await prisma.maintenanceAccount.update({ where: { id: accountId }, data: { payload: { id: accountId, name: '命令夹具', dept: '测试', site: '注塑' } } })
    try {
      await client.patch('/api/maintenance/v2/repairs/' + id).set('Origin', origin)
        .send({ site: '注塑', version: 1, replyDate: '2026-12-17' }).expect(403)
      await client.post('/api/maintenance/v2/repairs/' + id + '/urges').set('Origin', origin)
        .send({ site: '注塑', version: 1 }).expect(403)
      await client.patch('/api/maintenance/v2/repairs/' + id).set('Origin', origin)
        .send({ site: '注塑', version: 1, repairerId: accountId }).expect(403)
      expect((await prisma.maintenanceOrder.findUniqueOrThrow({ where: { id } })).version).toBe(1)
      await prisma.maintenanceAccount.update({ where: { id: accountId }, data: { payload: { id: accountId, name: '命令夹具', dept: '测试', wr: '制工', site: '注塑' } } })
      await client.post('/api/maintenance/v2/repairs').set('Origin', origin)
        .send({ site: '注塑', partName: '伪造', reporterId: prefix + 'other' }).expect(403)
      const opened = await client.post('/api/maintenance/v2/repairs').set('Origin', origin)
        .send({ site: '注塑', partName: '普通角色开单', reporterId: accountId, priority: '普通' }).expect(200)
      createdIds.push(opened.body.data.id)
    } finally {
      await prisma.maintenanceAccount.update({ where: { id: accountId }, data: { payload: account.payload as never } })
    }
  })
})
