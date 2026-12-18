import type { INestApplication } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import bcrypt from 'bcryptjs'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AppModule } from '@/app.module'
import { PrismaService } from '@/common/prisma/prisma.service'
import { configureApp } from '@/configure-app'

const url = process.env.TEST_DATABASE_URL
const prefix = 'maintenance-work-fixture-'
const origin = 'http://localhost:5173'
const password = 'test-maintenance-work-password'
const roles = ['reporter', 'planner', 'repairer', 'acceptor', 'reader', 'admin'] as const
type Role = typeof roles[number]

describe.skipIf(!url)('维护待办、计划与按模追溯', () => {
  let app: INestApplication
  let prisma: PrismaService
  const clients = {} as Record<Role, ReturnType<typeof request.agent>>
  const ids: string[] = []
  const person = (role: Role) => prefix + role
  async function cleanup() {
    await prisma.maintenanceOrder.deleteMany({ where: { id: { in: ids } } })
    await prisma.maintenanceIdentity.deleteMany({ where: { maintenanceAccountId: { startsWith: prefix } } })
    await prisma.maintenanceIdentityBatch.deleteMany({ where: { id: prefix } })
    await prisma.maintenanceAccount.deleteMany({ where: { id: { startsWith: prefix } } })
    await prisma.user.deleteMany({ where: { username: { startsWith: prefix } } })
  }
  beforeAll(async () => {
    if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('需要隔离测试库')
    app = (await Test.createTestingModule({ imports: [AppModule] }).compile()).createNestApplication()
    configureApp(app)
    await app.init()
    prisma = app.get(PrismaService)
    await cleanup()
    await prisma.maintenanceIdentityBatch.create({ data: { id: prefix, approverId: 'synthetic', digest: prefix, result: {} } })
    for (const role of roles) {
      const username = person(role)
      const user = await prisma.user.create({ data: { username, displayName: username, passwordHash: await bcrypt.hash(password, 4) } })
      const wr = role === 'reporter' || role === 'acceptor' ? '制工' : role === 'planner' ? '计划' : role === 'repairer' ? '模房' : ''
      await prisma.maintenanceAccount.create({ data: { id: username, payload: {
        id: username, name: username, sites: ['注塑', '压铸'], siteScopeExplicit: true,
        wr, wrYz: wr, admin: role === 'admin', dept: role === 'reader' ? '查阅' : '制造工程',
        ...(role === 'acceptor' ? { title: '主管' } : {}),
      } } })
      await prisma.maintenanceIdentity.create({ data: { maintenanceAccountId: username, userId: user.id, batchId: prefix, status: 'BOUND' } })
      clients[role] = request.agent(app.getHttpServer())
      await clients[role].post('/api/maintenance/auth/login').set('Origin', origin).send({ username, password }).expect(200)
    }
  })
  afterAll(async () => { try { if (prisma) await cleanup() } finally { await app?.close() } })
  async function create(site: string, suffix: string) {
    const result = await clients.reporter.post('/api/maintenance/v2/repairs').set('Origin', origin)
      .send({ site, no: prefix + suffix, moldNo: '0007', partName: '交接测试', openDate: '2026-12-01' }).expect(200)
    ids.push(result.body.data.id)
    return result.body.data.id as string
  }
  async function detail(role: Role, site: string, id: string) {
    return (await clients[role].get('/api/maintenance/v2/repairs/' + id).query({ site }).expect(200)).body.data
  }
  async function write(role: Role, site: string, id: string, body: Record<string, unknown>, action?: string) {
    const current = await detail(role, site, id)
    const path = '/api/maintenance/v2/repairs/' + id
    const result = action ? clients[role].post(path + '/' + action) : clients[role].patch(path)
    await result.set('Origin', origin).send({ site, version: current.version, ...body }).expect(200)
    return detail(role, site, id)
  }

  it.each(['注塑', '压铸'])('desktopToPhone: %s 同单流转、待办刷新及验收退回保留原记录', async site => {
    const foreignCount = await prisma.repairOrder.count()
    const id = await create(site, site)
    const todos = await clients.repairer.get('/api/maintenance/v2/todos').query({ site, pageSize: 20 }).expect(200)
    expect(todos.body.data.list.map((row: { id: string }) => row.id)).toContain(id)
    expect(todos.body.data.total).toBeGreaterThan(0)
    await write('reporter', site, id, {}, 'urges')
    await write('repairer', site, id, {}, 'claims')
    const planner: Role = site === '注塑' ? 'planner' : 'repairer'
    await write(planner, site, id, { reqDate: '2026-12-20', priority: '特急', queueNo: '1', firstReplyDate: '2026-12-02' })
    const plans = await clients[planner].get('/api/maintenance/v2/plans').query({ site, q: prefix, pageSize: 20 }).expect(200)
    expect(plans.body.data.list.map((row: { id: string }) => row.id)).toContain(id)
    await write('repairer', site, id, { replyDate: '2026-12-03', arriveDate: '2026-12-04' })
    expect((await detail('reporter', site, id)).status).toBe('待试模')
    await write('reporter', site, id, { trialDate: '2026-12-05' })
    await write('reporter', site, id, { confirmDate: '2026-12-06', result: 'OK' })
    await write('acceptor', site, id, { result: '合格' }, 'acceptances')
    const final = await detail('reporter', site, id)
    expect(final.status).toBe('已结案')
    expect(final.acceptResult).toBe('合格')
    expect(final.log.map((entry: { actorId: string }) => entry.actorId)).toEqual(expect.arrayContaining([person('reporter'), person('repairer'), person('acceptor')]))
    const done = await clients.repairer.get('/api/maintenance/v2/todos').query({ site, pageSize: 100 }).expect(200)
    expect(done.body.data.list.map((row: { id: string }) => row.id)).not.toContain(id)
    const trace = await clients.reader.get('/api/maintenance/v2/molds').query({ site, moldNo: '0007', pageSize: 20 }).expect(200)
    expect(trace.body.data.list).toContainEqual(expect.objectContaining({ moldKey: '0007' }))
    const history = await clients.reader.get('/api/maintenance/v2/molds/0007/repairs').query({ site, q: prefix + site, pageSize: 20 }).expect(200)
    expect(history.body.data.list.map((row: { id: string }) => row.id)).toContain(id)

    const rejected = await create(site, site + '-reject')
    await write('repairer', site, rejected, {}, 'claims')
    await write('repairer', site, rejected, { arriveDate: '2026-12-04' })
    await write('reporter', site, rejected, { trialDate: '2026-12-05', result: 'OK' })
    const before = await prisma.maintenanceOrder.findUniqueOrThrow({ where: { id: rejected } })
    await write('acceptor', site, rejected, { result: '不合格', remark: '待返修保留历史' }, 'acceptances')
    expect((await detail('reporter', site, rejected)).status).toBe('待返修')
    const after = await prisma.maintenanceOrder.findUniqueOrThrow({ where: { id: rejected } })
    expect(after.position).toBe(before.position)
    expect(after.deletedAt).toBeNull()
    expect((after.payload as { log: unknown[] }).log).toHaveLength((before.payload as { log: unknown[] }).log.length + 1)
    expect(await prisma.repairOrder.count()).toBe(foreignCount)
  })

  it('待办超过100条仍去重分页并返回完整total，不因多分组截断遗漏', async () => {
    const expected = Array.from({ length: 123 }, (_, index) => prefix + 'paged-' + String(index).padStart(3, '0'))
    ids.push(...expected)
    await prisma.maintenanceOrder.createMany({ data: expected.map(id => ({ id, payload: {
      id, site: '注塑', no: id, partName: '分页待办', openDate: '2026-12-01',
      reporter: person('repairer'), reporterId: person('repairer'), repairer: person('repairer'),
      repairerId: person('repairer'), reqDate: '2026-12-02', log: [],
    } })) })
    const received: string[] = []
    for (let page = 1; page <= 8; page++) {
      const response = await clients.repairer.get('/api/maintenance/v2/todos')
        .query({ site: '注塑', q: prefix + 'paged-', page, pageSize: 20 }).expect(200)
      expect(response.body.data.total).toBe(123)
      expect(response.body.data.page).toBe(page)
      expect(response.body.data.pageSize).toBe(20)
      expect(response.body.data.list).toHaveLength(page <= 6 ? 20 : page === 7 ? 3 : 0)
      received.push(...response.body.data.list.map((row: { id: string }) => row.id))
    }
    expect(new Set(received).size).toBe(123)
    expect(received.sort()).toEqual(expected)
  })

  it('同名但不同ID及姓名only记录不授予本人待办，可靠关联仍可见', async () => {
    const own = prefix + 'identity-own'
    const foreign = prefix + 'identity-other'
    const historical = prefix + 'identity-name-only'
    ids.push(own, foreign, historical)
    await prisma.maintenanceOrder.createMany({ data: [own, foreign, historical].map(id => ({ id, payload: {
      id, site: '注塑', no: id, openDate: '2026-12-01', partName: '人员关系待办',
      repairer: person('repairer'), ...(id === historical ? {} : { repairerId: person(id === own ? 'repairer' : 'reader') }),
      reporter: person('reporter'), reporterId: person('reporter'), log: [],
    } })) })
    const result = await clients.repairer.get('/api/maintenance/v2/todos')
      .query({ site: '注塑', q: prefix + 'identity-', pageSize: 20 }).expect(200)
    expect(result.body.data.total).toBe(1)
    expect(result.body.data.list.map((row: { id: string }) => row.id)).toEqual([own])
  })

  it.each(['plans', 'molds'])('%s 按授权厂区筛选且撤销厂区后立即403', async resource => {
    const injection = prefix + resource + '-injection'
    const casting = prefix + resource + '-casting'
    ids.push(injection, casting)
    await prisma.maintenanceOrder.createMany({ data: [injection, casting].map(id => ({ id, payload: {
      id, site: id === injection ? '注塑' : '压铸', no: id, moldNo: '000700',
      openDate: '2026-12-01', partName: '授权筛选', log: [],
    } })) })
    for (const site of ['注塑', '压铸']) {
      const response = await clients.reader.get('/api/maintenance/v2/' + resource)
        .query({ site, q: prefix + resource + '-', moldNo: '000700', pageSize: 20 }).expect(200)
      expect(response.body.data.total).toBe(1)
      if (resource === 'molds') {
        expect(response.body.data.list).toEqual([expect.objectContaining({ moldKey: '000700', orderCount: 1 })])
        const history = await clients.reader.get('/api/maintenance/v2/molds/000700/repairs')
          .query({ site, q: prefix + resource + '-', pageSize: 20 }).expect(200)
        expect(history.body.data.list.map((row: { id: string }) => row.id)).toEqual([site === '注塑' ? injection : casting])
      } else expect(response.body.data.list.map((row: { id: string }) => row.id)).toEqual([site === '注塑' ? injection : casting])
    }
    const account = await prisma.maintenanceAccount.findUniqueOrThrow({ where: { id: person('reader') } })
    try {
      await prisma.maintenanceAccount.update({ where: { id: account.id }, data: {
        payload: { ...(account.payload as Record<string, string>), sites: ['注塑'], siteScopeExplicit: true },
      } })
      await clients.reader.get('/api/maintenance/v2/' + resource).query({ site: '压铸' }).expect(403)
      const response = await clients.reader.get('/api/maintenance/v2/' + resource)
        .query({ site: '注塑', q: casting, pageSize: 20 }).expect(200)
      expect(response.body.data.total).toBe(0)
      expect(response.body.data.list).toEqual([])
    } finally {
      await prisma.maintenanceAccount.update({ where: { id: account.id }, data: { payload: account.payload as never } })
    }
  })

  it('按模归集在数据库全量去重后分页，fallback key历史钻取不串模不跨厂', async () => {
    const stem = prefix + 'mold-groups-'
    const rows = Array.from({ length: 25 }, (_, index) => ({ id: stem + index, payload: {
      id: stem + index, site: '注塑', no: stem + index, moldNo: stem + 'same', openDate: '2026-12-01', log: [],
      remark: stem,
    } }))
    const fallback = stem + 'fallback'
    rows.push({ id: fallback, payload: { id: fallback, site: '注塑', no: fallback, moldNo: '', openDate: '2026-12-01', log: [], remark: stem } })
    const blank = stem + 'no-identity'
    rows.push({ id: blank, payload: { id: blank, site: '注塑', no: '', moldNo: '', openDate: '2026-12-01', log: [], remark: stem } })
    ids.push(...rows.map(row => row.id))
    await prisma.maintenanceOrder.createMany({ data: rows })
    const found: string[] = []
    for (const page of [1, 2]) {
      const response = await clients.reader.get('/api/maintenance/v2/molds')
        .query({ site: '注塑', q: stem, page, pageSize: 1 }).expect(200)
      expect(response.body.data.total).toBe(2)
      expect(response.body.data.list).toHaveLength(1)
      const group = response.body.data.list[0]
      found.push(group.moldKey)
      expect(group.orderCount).toBe(group.moldKey === fallback ? 1 : 25)
    }
    expect(new Set(found)).toEqual(new Set([fallback, stem + 'same']))
    const history = await clients.reader.get('/api/maintenance/v2/molds/' + encodeURIComponent(fallback) + '/repairs')
      .query({ site: '注塑', pageSize: 20 }).expect(200)
    expect(history.body.data.total).toBe(1)
    expect(history.body.data.list.map((row: { id: string }) => row.id)).toEqual([fallback])
    const otherSite = await clients.reader.get('/api/maintenance/v2/molds/' + encodeURIComponent(fallback) + '/repairs')
      .query({ site: '压铸', pageSize: 20 }).expect(200)
    expect(otherSite.body.data.total).toBe(0)
    await clients.reader.get('/api/maintenance/v2/repairs/' + blank).query({ site: '注塑' }).expect(200)
  })

  it.each(['todos', 'plans'])('%s 复用特急与特急日期排序，不按数据库旧position先后', async resource => {
    const stem = prefix + resource + '-sort-'
    const rows = [
      { suffix: 'normal', priority: '普通', urgentDate: '', reqDate: '2026-12-20' },
      { suffix: 'urgent-late', priority: '特急', urgentDate: '2026-12-12', reqDate: '' },
      { suffix: 'urgent-early', priority: '特急', urgentDate: '2026-12-10', reqDate: '' },
    ]
    ids.push(...rows.map(row => stem + row.suffix))
    await prisma.maintenanceOrder.createMany({ data: rows.map(row => ({ id: stem + row.suffix, payload: {
      id: stem + row.suffix, no: stem + row.suffix, site: '注塑', openDate: '2026-12-01',
      priority: row.priority, urgentDate: row.urgentDate, reqDate: row.reqDate, log: [],
    } })) })
    const response = await clients.repairer.get('/api/maintenance/v2/' + resource)
      .query({ site: '注塑', q: stem, pageSize: 20 }).expect(200)
    expect(response.body.data.list.map((row: { id: string }) => row.id))
      .toEqual(['urgent-early', 'urgent-late', 'normal'].map(suffix => stem + suffix))
  })

  it('人员候选仅返回授权厂区最小身份字段，选择ID派工后本人待办及可写权限贯通', async () => {
    const response = await clients.admin.get('/api/maintenance/v2/personnel-options').query({ site: '注塑' }).expect(200)
    const options = response.body.data
    expect(options).toContainEqual(expect.objectContaining({ id: person('repairer'), name: person('repairer') }))
    for (const option of options) expect(Object.keys(option).sort()).toEqual(['dept', 'id', 'name'])
    const id = await create('注塑', 'assigned-by-id')
    await write('admin', '注塑', id, { repairerId: person('repairer'), confirmerId: person('reporter') })
    const own = await clients.repairer.get('/api/maintenance/v2/todos').query({ site: '注塑', q: prefix + 'assigned-by-id' }).expect(200)
    expect(own.body.data.list.map((row: { id: string }) => row.id)).toContain(id)
    const assigned = await detail('repairer', '注塑', id)
    expect(assigned.repairerId).toBe(person('repairer'))
    expect(assigned.confirmerId).toBe(person('reporter'))
    expect(assigned.perms).toContain('replyDate')
  })

  it.each(['normal', 'fallback'])('按模历史CSV保持两模隔离：%s身份', async kind => {
    const selected = await create('注塑', 'csv-' + kind + '-selected')
    const other = await create('注塑', 'csv-' + kind + '-other')
    const key = kind === 'normal' ? '0007/CSV' : prefix + 'csv-' + kind + '-selected'
    await write('admin', '注塑', selected, { moldNo: kind === 'normal' ? key : '' })
    await write('admin', '注塑', other, { moldNo: 'other-CSV' })
    const history = await clients.reader.get('/api/maintenance/v2/molds/' + encodeURIComponent(key) + '/repairs')
      .query({ site: '注塑' }).expect(200)
    expect(history.body.data.list.map((row: { id: string }) => row.id)).toContain(selected)
    expect(history.body.data.list.map((row: { id: string }) => row.id)).not.toContain(other)
    const csv = await clients.reader.get('/api/maintenance/v2/ledger.csv').query({ site: '注塑', moldNo: key }).expect(200)
    expect(csv.text).toContain(prefix + 'csv-' + kind + '-selected')
    expect(csv.text).not.toContain(prefix + 'csv-' + kind + '-other')
  })

  it('人员选项隔离禁用与跨厂账户，同名选项保留各ID且不把历史姓名绑定为本人', async () => {
    const peer = prefix + 'same-name-peer'
    const disabled = prefix + 'disabled-option'
    const foreign = prefix + 'foreign-option'
    await prisma.maintenanceAccount.createMany({ data: [
      { id: peer, payload: { name: person('repairer'), dept: '同名隔离', sites: ['注塑'], siteScopeExplicit: true } },
      { id: disabled, payload: { name: '禁用', disabled: true, sites: ['注塑'], siteScopeExplicit: true } },
      { id: foreign, payload: { name: '跨厂', sites: ['压铸'], siteScopeExplicit: true } },
    ] })
    const options = await clients.admin.get('/api/maintenance/v2/personnel-options').query({ site: '注塑' }).expect(200)
    expect(options.body.data.filter((row: { name: string }) => row.name === person('repairer')).map((row: { id: string }) => row.id))
      .toEqual(expect.arrayContaining([peer, person('repairer')]))
    expect(options.body.data.map((row: { id: string }) => row.id)).not.toEqual(expect.arrayContaining([disabled]))
    expect(options.body.data.map((row: { id: string }) => row.id)).not.toEqual(expect.arrayContaining([foreign]))
    const id = await create('注塑', 'same-name-assignment')
    await write('admin', '注塑', id, { repairerId: peer })
    const actual = await detail('repairer', '注塑', id)
    expect(actual.repairerId).toBe(peer)
    expect(actual.perms).not.toContain('replyDate')
    const mine = await clients.repairer.get('/api/maintenance/v2/todos').query({ site: '注塑', q: prefix + 'same-name-assignment' }).expect(200)
    expect(mine.body.data.total).toBe(0)
    await clients.repairer.get('/api/maintenance/v2/personnel-options').query({ site: '未授权厂' }).expect(403)
    await clients.repairer.patch('/api/maintenance/v2/repairs/' + id).set('Origin', origin)
      .send({ site: '注塑', version: actual.version, replyDate: '2026-12-10' }).expect(403)
  })

  it.each(['todos', 'plans', 'molds'])('%s 的 mine=dept 与台账导出口径一致，不混入其他部门', async resource => {
    const own = prefix + resource + '-department-own'
    const other = prefix + resource + '-department-other'
    ids.push(own, other)
    await prisma.maintenanceOrder.createMany({ data: [own, other].map(id => ({ id, payload: {
      id, site: '注塑', no: id, moldNo: id, openDate: '2026-12-01',
      dept: id === own ? '制造工程' : '隔离外部门', repairer: '', log: [],
    } })) })
    const query = { site: '注塑', q: prefix + resource + '-department-', mine: 'dept', pageSize: 20 }
    const response = await clients.repairer.get('/api/maintenance/v2/' + resource).query(query).expect(200)
    expect(response.body.data.total).toBe(1)
    expect(JSON.stringify(response.body.data.list)).toContain(own)
    expect(JSON.stringify(response.body.data.list)).not.toContain(other)
    const ledger = await clients.repairer.get('/api/maintenance/v2/repairs').query(query).expect(200)
    expect(ledger.body.data.total).toBe(1)
    expect(ledger.body.data.list.map((row: { id: string }) => row.id)).toEqual([own])
    const { pageSize: _pageSize, ...csvQuery } = query
    const csv = await clients.repairer.get('/api/maintenance/v2/ledger.csv').query(csvQuery).expect(200)
    expect(csv.text).toContain(own)
    expect(csv.text).not.toContain(other)
  })

  it('读者不能写、压铸计划不能代填、冲突不增加审计、跨厂隐藏与管理员软删保号', async () => {
    const id = await create('压铸', 'negative')
    const initial = await detail('reader', '压铸', id)
    expect(initial.perms).toEqual([])
    for (const role of ['reader', 'planner'] as const) {
      await clients[role].patch('/api/maintenance/v2/repairs/' + id).set('Origin', origin)
        .send({ site: '压铸', version: initial.version, reqDate: '2026-12-20' }).expect(403)
    }
    await clients.reader.post('/api/maintenance/v2/repairs').set('Origin', origin).send({ site: '压铸', partName: '不可开单' }).expect(403)
    await clients.reader.post('/api/maintenance/v2/repairs/' + id + '/claims').set('Origin', origin).send({ site: '压铸', version: 1 }).expect(403)
    await write('repairer', '压铸', id, { reqDate: '2026-12-19' })
    const before = await prisma.maintenanceOrder.findUniqueOrThrow({ where: { id } })
    await clients.repairer.patch('/api/maintenance/v2/repairs/' + id).set('Origin', origin)
      .send({ site: '压铸', version: initial.version, reqDate: '2026-12-21' }).expect(409)
    expect(await prisma.maintenanceOrder.findUniqueOrThrow({ where: { id } })).toEqual(before)
    await clients.reader.get('/api/maintenance/v2/repairs/' + id).query({ site: '注塑' }).expect(404)
    await clients.admin.delete('/api/maintenance/v2/repairs/' + id).set('Origin', origin).send({ site: '压铸', version: before.version }).expect(200)
    await clients.reader.get('/api/maintenance/v2/repairs/' + id).query({ site: '压铸' }).expect(404)
    await clients.reporter.post('/api/maintenance/v2/repairs').set('Origin', origin)
      .send({ site: '压铸', no: prefix + 'negative', partName: '编号保留' }).expect(400)
  })
})
