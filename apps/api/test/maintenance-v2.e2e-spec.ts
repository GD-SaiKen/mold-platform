/**
 * @file 维护台账 V2 只读契约
 * @description 使用隔离测试库核对维护 Cookie、台账分页、详情、汇总及导出
 * @author Codex
 * @date 2026-12-17
 */
import type { INestApplication } from '@nestjs/common'

import { Test } from '@nestjs/testing'
import bcrypt from 'bcryptjs'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AppModule } from '@/app.module'
import { PrismaService } from '@/common/prisma/prisma.service'
import { configureApp } from '@/configure-app'

const url = process.env.TEST_DATABASE_URL
const prefix = 'maintenance-v2-fixture-'
const accountId = prefix + 'personnel'
const username = prefix + 'main-account'
const batchId = prefix + 'batch'
const fixtureName = '维护V2台账%_夹具'
const personnel = { id: accountId, name: fixtureName, dept: '承接夹具', site: '注塑', wr: '计划' }
const password = 'test-maintenance-credential'
const origin = 'http://localhost:5173'
const firstId = prefix + '0'
const foreignId = prefix + 'die-casting'
const deletedId = prefix + 'deleted'
const idList = Array.from({ length: 103 }, (_, index) => prefix + index)
const log = Array.from({ length: 35 }, (_, index) => ({
  at: '2026-10-02T02:00:00.000Z', by: fixtureName, action: '记录' + index, privateNote: '不公开',
}))

function row(id: string) {
  return { id, no: '工单-' + id, reporter: fixtureName, openDate: id === firstId ? '2026-10-01' : '2026-10-02', priority: '特急',
    reqDate: '2026-10-03', replyDate: '2026-10-05', firstReplyDate: '2026-10-04',
    dept: '生产', repairer: fixtureName, source: '验收夹具', internalOnly: '不公开' }
}

describe.skipIf(!url)('维护 V2 台账读取', () => {
  let app: INestApplication
  let prisma: PrismaService
  let client: ReturnType<typeof request.agent>

  async function cleanup() {
    await prisma.maintenanceOrder.deleteMany({ where: { id: { in: [...idList, foreignId, deletedId] } } })
    await prisma.maintenanceIdentity.deleteMany({ where: { maintenanceAccountId: accountId } })
    await prisma.maintenanceIdentityBatch.deleteMany({ where: { id: batchId } })
    await prisma.maintenanceAccount.deleteMany({ where: { id: accountId } })
    await prisma.user.deleteMany({ where: { username } })
  }

  beforeAll(async () => {
    if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('维护 V2 需要专用 *_test 数据库')
    const testing = await Test.createTestingModule({ imports: [AppModule] }).compile()
    app = testing.createNestApplication()
    configureApp(app)
    await app.init()
    prisma = app.get(PrismaService)
    await cleanup()
    const user = await prisma.user.create({ data: {
      username, displayName: '主账号姓名', passwordHash: await bcrypt.hash(password, 4),
    } })
    await prisma.maintenanceAccount.create({ data: {
      id: accountId, payload: personnel,
    } })
    await prisma.maintenanceIdentityBatch.create({ data: { id: batchId, approverId: user.id, digest: batchId, result: {} } })
    await prisma.maintenanceIdentity.create({ data: { maintenanceAccountId: accountId, userId: user.id, batchId, status: 'BOUND' } })
    await prisma.maintenanceOrder.createMany({ data: [
      ...idList.map(id => ({ id, payload: { ...row(id), ...(id === firstId ? { log } : {}) } })),
      { id: foreignId, payload: { ...row(foreignId), site: '压铸' } },
      { id: deletedId, payload: row(deletedId), deletedAt: new Date() },
    ] })
    client = request.agent(app.getHttpServer())
    await client.post('/api/maintenance/auth/login').set('Origin', origin).send({ username, password }).expect(200)
  })

  afterAll(async () => {
    try {
      if (prisma) await cleanup()
    } finally {
      await app?.close()
    }
  })

  const filters = { site: '注塑', q: fixtureName, dept: '承接夹具', judge: 'jump', missing: 'part', mine: '1' }

  it('boundLedger', async () => {
    const sizes: number[] = []
    const ids: string[] = []
    for (let page = 1; page <= 7; page++) {
      const { body } = await client.get('/api/maintenance/v2/repairs').query({ ...filters, page, pageSize: 20 }).expect(200)
      expect(body).toMatchObject({ code: 200, msg: 'success', data: { total: 103, page, pageSize: 20 } })
      sizes.push(body.data.list.length)
      ids.push(...body.data.list.map(({ id }: { id: string }) => id))
      for (const item of body.data.list) {
        expect(item).not.toHaveProperty('internalOnly')
        expect(item).not.toHaveProperty('log')
      }
    }
    expect(sizes).toEqual([20, 20, 20, 20, 20, 3, 0])
    expect(ids).toEqual(idList)

    const legacyIds: string[] = []
    for (const [index, size] of [25, 25, 25, 25, 3].entries()) {
      const { body } = await client.get('/api/maintenance/repairs').query({ ...filters, limit: 25, offset: index * 25 }).expect(200)
      expect(body).toMatchObject({ total: 103, limit: 25, offset: index * 25 })
      expect(body.repairs).toHaveLength(size)
      legacyIds.push(...body.repairs.map(({ id }: { id: string }) => id))
    }
    expect(legacyIds).toEqual(ids)

    const csv = await client.get('/api/maintenance/v2/ledger.csv').query(filters).expect(200).expect('Content-Type', /text\/csv/)
    expect(csv.text.charCodeAt(0)).toBe(0xfeff)
    const [header, ...rows] = csv.text.split('\r\n')
    expect(header.replace(/^\uFEFF/, '').split(',')[0]).toBe('工单ID')
    expect(rows.map((line: string) => line.split(',')[0])).toEqual(ids)
    const legacyCsv = await client.get('/api/maintenance/export.csv').query(filters).expect(200)
    const [legacyHeader, ...legacyRows] = legacyCsv.text.split('\r\n')
    expect(header).toBe('\uFEFF工单ID,' + legacyHeader.slice(1))
    expect(legacyRows).toEqual([...rows.slice(1), rows[0]].map(line => line.slice(line.indexOf(',') + 1)))
    await client.get('/api/maintenance/v2/ledger.csv').query({ ...filters, page: 6, pageSize: 20 }).expect(400)
  })

  it('默认分页并拒绝越界参数', async () => {
    const { body } = await client.get('/api/maintenance/v2/repairs').query(filters).expect(200)
    expect(body.data).toMatchObject({ page: 1, pageSize: 10 })
    expect(body.data.list).toHaveLength(10)
    await client.get('/api/maintenance/v2/repairs').query({ page: 0 }).expect(400)
    await client.get('/api/maintenance/v2/repairs').query({ pageSize: 101 }).expect(400)
  })

  it('本部门筛选使用维护身份，和显式部门交集，缺少部门时返回空结果', async () => {
    const { mine: _mine, dept: _dept, ...otherFilters } = filters
    const mine = { ...otherFilters, mine: 'dept' }
    const list = await client.get('/api/maintenance/v2/repairs').query(mine).expect(200)
    expect(list.body.data.total).toBe(103)
    const csv = await client.get('/api/maintenance/v2/ledger.csv').query(mine).expect(200)
    expect(csv.text.split('\r\n')).toHaveLength(104)

    const excluded = await client.get('/api/maintenance/v2/repairs').query({ ...mine, dept: '其它部门' }).expect(200)
    expect(excluded.body.data.total).toBe(0)

    await prisma.maintenanceAccount.update({ where: { id: accountId }, data: { payload: { ...personnel, dept: ' ' } } })
    try {
      const empty = await client.get('/api/maintenance/v2/repairs').query(mine).expect(200)
      expect(empty.body.data.total).toBe(0)
      const emptyCsv = await client.get('/api/maintenance/v2/ledger.csv').query(mine).expect(200)
      expect(emptyCsv.text.split('\r\n')).toHaveLength(1)
      const legacy = await client.get('/api/maintenance/repairs').query(mine).expect(200)
      expect(legacy.body.total).toBe(103)
    } finally {
      await prisma.maintenanceAccount.update({ where: { id: accountId }, data: { payload: personnel } })
    }
  })

  it('只返回获准工单的公开字段与最新 30 条日志', async () => {
    const { body } = await client.get('/api/maintenance/v2/repairs/' + firstId).expect(200)
    expect(body.data).toMatchObject({
      id: firstId, site: '注塑', status: '维修中', repairDept: '承接夹具', arriveDate: null,
      sla: { replyDue: '2026-10-03', trialDue: null, confirmDue: null },
    })
    expect(body.data.perms).toEqual(expect.arrayContaining(['reqDate', 'queueNo']))
    expect(body.data).not.toHaveProperty('internalOnly')
    expect(body.data.log).toEqual(log.slice(-30).reverse().map(({ at, by, action }) => ({ at, by, action })))
    await client.get('/api/maintenance/v2/repairs/' + foreignId).expect(404)
    await client.get('/api/maintenance/v2/repairs/' + deletedId).expect(404)

    await prisma.maintenanceAccount.update({ where: { id: accountId }, data: {
      payload: { ...personnel, sites: ['注塑', '压铸'], wr: '', wrYz: '模房' },
    } })
    try {
      const injection = await client.get('/api/maintenance/v2/repairs/' + firstId).query({ site: '注塑' }).expect(200)
      expect(injection.body.data.perms).not.toContain('reqDate')
      const dieCasting = await client.get('/api/maintenance/v2/repairs/' + foreignId).query({ site: '压铸' }).expect(200)
      expect(dieCasting.body.data).toMatchObject({ id: foreignId, site: '压铸' })
      expect(dieCasting.body.data.perms).toEqual(expect.arrayContaining(['reqDate', 'queueNo']))
    } finally {
      await prisma.maintenanceAccount.update({ where: { id: accountId }, data: { payload: personnel } })
    }
  })

  it('拒绝仅持有新模 Cookie、兼容 Bearer 或仍需改密的请求', async () => {
    const mold = request.agent(app.getHttpServer())
    await mold.post('/api/auth/login').set('Origin', origin).send({ username, password }).expect(200)
    await mold.get('/api/maintenance/v2/repairs').expect(401).expect(({ body }) => {
      expect(body).toMatchObject({ code: 401, data: null, msg: 'unauthorized' })
    })
    const legacy = await request(app.getHttpServer()).post('/api/maintenance/login')
      .set('Origin', origin).send({ username, password }).expect(200)
    await request(app.getHttpServer()).get('/api/maintenance/v2/repairs')
      .set('Authorization', 'Bearer ' + legacy.body.token).expect(401)
    await client.get('/api/maintenance/v2/repairs').query({ site: '压铸' }).expect(403)
    await prisma.user.update({ where: { username }, data: { mustChangePassword: true } })
    try {
      await client.get('/api/maintenance/v2/repairs').expect(403)
    } finally {
      await prisma.user.update({ where: { username }, data: { mustChangePassword: false } })
    }
  })

  it('复用原版厂区月汇总口径', async () => {
    const legacy = await client.get('/api/maintenance/summary').query({ site: '注塑', view: 'ledger' }).expect(200)
    const { body } = await client.get('/api/maintenance/v2/ledger-summary').query({ site: '注塑' }).expect(200)
    expect(body.data).toEqual(legacy.body)
    expect(body.data.buckets).toContainEqual({ key: '2026-10', orders: expect.any(Number) })
    await client.get('/api/maintenance/v2/ledger-summary').query({ site: '压铸' }).expect(403)
  })

  it('未知的 V2 路由使用标准 404', async () => {
    await client.patch('/api/maintenance/v2/unknown').expect(404).expect(({ body }) => {
      expect(body).toMatchObject({ code: 404, data: null, msg: 'not_found' })
    })
    await request(app.getHttpServer()).get('/api/maintenance/v2').expect(404)
  })
})
