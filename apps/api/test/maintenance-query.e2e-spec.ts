/**
 * @file 维护平台读取契约
 * @description 使用隔离测试库检验分页、筛选、授权与导出
 * @author Codex
 * @date 2026-12-16
 */
import type { INestApplication } from '@nestjs/common'

import { createHash } from 'node:crypto'

import { Test } from '@nestjs/testing'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { AppModule } from '@/app.module'
import { PrismaService } from '@/common/prisma/prisma.service'
import { configureApp } from '@/configure-app'
import { MaintenanceRepository } from '@/modules/maintenance/maintenance.repository'
import { MaintenanceQueryRepository } from '@/modules/maintenance/persistence/maintenance-query.repository'

const accountId = 'query-fixture-user'
const token = 'ba'.repeat(24)
const digest = createHash('sha256').update(token).digest('hex')
const prefix = 'query-fixture-'
const fixtureName = '分页夹具%_'
const fixture = {
  no: fixtureName, reporter: fixtureName, openDate: '2026-10-02', priority: '特急', reqDate: '2026-10-03',
  replyDate: '2026-10-05', firstReplyDate: '2026-10-04', dept: '生产', repairer: fixtureName,
}
const orders = [
  ...Array.from({ length: 103 }, (_, i) => ({ id: prefix + i, payload: { id: prefix + i, ...fixture, no: fixtureName + '-' + i } })),
  { id: prefix + 'other', payload: { id: prefix + 'other', ...fixture, site: '压铸' } },
  { id: prefix + 'deleted', payload: { id: prefix + 'deleted', ...fixture, no: fixtureName + '-deleted' }, deletedAt: new Date() },
  { id: prefix + 'confirm-only', payload: {
    id: prefix + 'confirm-only', no: '历史确认缺试模', confirmDate: '2026-10-05',
  } },
]
const url = process.env.TEST_DATABASE_URL

describe.skipIf(!url)('3100 数据库分页', () => {
  let app: INestApplication
  let prisma: PrismaService
  let repository: MaintenanceRepository

  async function cleanup() {
    await prisma.maintenanceOrder.deleteMany({ where: { id: { in: orders.map(({ id }) => id) } } })
    await prisma.maintenanceAccount.deleteMany({ where: { id: { in: [accountId, prefix + 'duplicate'] } } })
  }

  beforeAll(async () => {
    if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('分页用例需要专用 *_test 数据库')
    const testing = await Test.createTestingModule({ imports: [AppModule] }).compile()
    app = testing.createNestApplication()
    configureApp(app)
    await app.init()
    prisma = app.get(PrismaService)
    repository = app.get(MaintenanceRepository)
    await cleanup()
    await prisma.maintenanceAccount.createMany({ data: [
      { id: accountId, payload: { id: accountId, username: accountId, name: fixtureName, dept: '承接夹具' } },
      { id: prefix + 'duplicate', payload: { id: prefix + 'duplicate', name: fixtureName, dept: '错误承接部门' } },
    ] })
    await prisma.maintenanceSession.create({ data: {
      digest, userId: accountId, createdAt: new Date(), expiresAt: new Date(Date.now() + 3600_000),
    } })
    await prisma.maintenanceOrder.createMany({ data: orders })
  })

  afterAll(async () => {
    try {
      if (prisma) await cleanup()
    } finally {
      await app?.close()
    }
  })

  function get(resource: string) {
    return request(app.getHttpServer()).get('/api/maintenance/' + resource).set('Authorization', 'Bearer ' + token)
  }

  it('从数据库只取当页，越界仍返回精确总数', async () => {
    const fullRead = vi.spyOn(repository, 'read')
    try {
      const ids: string[] = []
      for (const [index, size] of [25, 25, 25, 25, 3, 0].entries()) {
        const offset = index * 25
        const { body } = await get('repairs').query({
          site: '注塑', q: fixtureName, dept: '承接夹具', judge: 'jump', missing: 'part', mine: '1', limit: 25, offset,
        }).expect(200)
        expect(body).toMatchObject({ total: 103, limit: 25, offset })
        expect(body.repairs).toHaveLength(size)
        ids.push(...body.repairs.map(({ id }: { id: string }) => id))
      }
      expect(ids).toEqual(Array.from({ length: 103 }, (_, i) => prefix + i))
      expect(fullRead.mock.calls.some(([, , includeRepairs]) => includeRepairs)).toBe(false)
    } finally {
      fullRead.mockRestore()
    }
  })

  it('导出相同命中集合及 BOM，忽略翻页参数', async () => {
    const response = await get('export.csv').query({ q: fixtureName, limit: 1, offset: 1 }).expect(200)
    expect(response.text.charCodeAt(0)).toBe(0xfeff)
    expect(response.text.split('\r\n')).toHaveLength(104)
  })

  it('轻量汇总仅返回月份与计数，禁止跨厂读取详情', async () => {
    const response = await get('summary?gran=month&limit=60&view=ledger').expect(200)
    const { body } = response
    expect(body.site).toBe('注塑')
    expect(body.buckets).toContainEqual({ key: '2026-10', orders: expect.any(Number) })
    expect(body.missingMoldCount).toBeGreaterThanOrEqual(103)
    await get('repairs/' + prefix + 'other').expect(404)
    await get('repairs').query({ site: '压铸' }).expect(403).expect(({ body }) => {
      expect(body.code).toBe('SITE_FORBIDDEN')
    })
    await get('repairs/' + prefix + 'deleted').expect(404)
    await get('repairs/' + prefix + '102').expect(200)
  })

  it('拒绝负 limit，避免兼容 slice 返回近乎全量工单', async () => {
    await get('repairs').query({ q: fixtureName, limit: -1 }).expect(400)
  })

  it('历史单缺试模日期时不判定确认是否及时，也不纳入确认超期筛选', async () => {
    const { body } = await get('repairs/' + prefix + 'confirm-only').expect(200)
    expect(body.repair).toMatchObject({ status: '待判定', judge: { v: '' } })
    const { body: page } = await get('repairs').query({ q: '历史确认缺试模', judge: 'v_no' }).expect(200)
    expect(page).toMatchObject({ total: 0, repairs: [] })
  })

  it('待办角标按完整分组计数，明细各组最多 100 条', async () => {
    const { body: stats } = await get('stats').expect(200)
    const { body: details } = await get('todo').expect(200)
    const { body: badge } = await get('todo?countsOnly=1').expect(200)
    expect(Object.keys(badge).sort()).toEqual(['counts', 'today'])
    expect(badge.counts).toEqual(details.counts)
    expect(badge.counts.fill).toBe(103)
    expect(stats.todoCounts).toEqual(badge.counts)
    expect(details.fill).toHaveLength(100)
    expect(details.fill[99].id).toBe(prefix + '99')
  })

  it('并发软删后，当前快照的总数与明细仍对应同一版本', async () => {
    const queries = app.get(MaintenanceQueryRepository)
    const scope = { site: '注塑', reporter: fixtureName, today: '2026-12-16' }
    const query = { q: fixtureName, limit: 25, offset: 100 }
    try {
      await repository.run(false, async (tx) => {
        const before = await queries.page(tx, scope, query)
        expect(before.total).toBe(103)
        await prisma.maintenanceOrder.update({
          where: { id: prefix + '102' }, data: { deletedAt: new Date() },
        })
        const sameSnapshot = await queries.page(tx, scope, query)
        expect(sameSnapshot.total).toBe(103)
        expect(sameSnapshot.repairs.map(({ id }) => id)).toEqual([prefix + '100', prefix + '101', prefix + '102'])
      })
      const { body } = await get('repairs').query(query).expect(200)
      expect(body.total).toBe(102)
      expect(body.repairs.map(({ id }: { id: string }) => id)).toEqual([prefix + '100', prefix + '101'])
    } finally {
      await prisma.maintenanceOrder.update({ where: { id: prefix + '102' }, data: { deletedAt: null } })
    }
  })
})
