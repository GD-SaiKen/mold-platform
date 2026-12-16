import 'reflect-metadata'
import { createHash, randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import type { INestApplication } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import bcrypt from 'bcryptjs'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { AppModule } from '@/app.module'
import { PrismaService } from '@/common/prisma/prisma.service'
import { configureApp } from '@/configure-app'
import type { Prisma } from '@/generated/prisma/client'
import { importLegacy } from '@/legacy-import/legacy-import.service'
import { readLegacySnapshot } from '@/legacy-import/legacy-snapshot'
import { MaintenanceIdentityService, type ApprovedBatch } from '@/modules/maintenance/maintenance-identity.service'
import { MaintenanceRepository } from '@/modules/maintenance/maintenance.repository'

describe('维护平台账号切换', () => {
  const prefix = randomUUID()
  const origin = 'http://localhost:5173'
  const oldPassword = 'legacy-maintenance-secret'
  const password = 'master-credential'
  let app: INestApplication
  let prisma: PrismaService

  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL
    if (!url || !new URL(url).pathname.endsWith('_test')) throw new Error('需要隔离的 *_test 数据库')
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile()
    app = module.createNestApplication()
    configureApp(app)
    await app.init()
    prisma = app.get(PrismaService)
  })

  afterAll(async () => {
    if (prisma) {
      const filter = { startsWith: prefix }
      await prisma.maintenanceIdentity.deleteMany({ where: { maintenanceAccountId: filter } })
      await prisma.maintenanceIdentityBatch.deleteMany({ where: { id: filter } })
      await prisma.maintenanceOrder.deleteMany({ where: { id: filter } })
      await prisma.maintenanceAttendance.deleteMany({ where: { month: filter } })
      await prisma.maintenanceAccount.deleteMany({ where: { id: filter } })
      const users = await prisma.user.findMany({ where: { username: filter }, select: { id: true } })
      await prisma.auditLog.deleteMany({ where: { OR: [{ entityId: filter }, { entityId: { in: users.map(({ id }) => id) } }] } })
      await prisma.user.deleteMany({ where: { username: filter } })
    }
    await app?.close()
  })

  async function personnel(suffix: string) {
    const id = prefix + suffix
    const payload = { id, username: id, name: '同名夹具', site: '注塑', sites: ['注塑', '压铸'],
      passwordHash: await bcrypt.hash(oldPassword, 4) }
    await prisma.maintenanceAccount.create({ data: { id, payload } })
    return { id, payload }
  }

  async function master(suffix: string, permissions = {}) {
    return prisma.user.create({ data: { username: prefix + suffix, displayName: '同名夹具',
      passwordHash: await bcrypt.hash(password, 4), ...permissions } })
  }

  async function markBound(maintenanceAccountId: string, userId: string, suffix: string) {
    const batchId = prefix + suffix
    await prisma.maintenanceIdentityBatch.create({ data: { id: batchId, digest: suffix, approverId: userId, result: {} } })
    await prisma.maintenanceIdentity.create({ data: { maintenanceAccountId, userId, batchId, status: 'BOUND' } })
  }

  const agent = () => request.agent(app.getHttpServer())
  const post = (client: ReturnType<typeof agent>, path: string, body: Record<string, unknown> = {}) =>
    client.post('/api/' + path).set('Origin', origin).send(body)

  it('cutoverCannotResurrectLegacyCredential', async () => {
    const existing = await personnel('legacy')
    const account = await master('master')
    const notYet = await personnel('not-yet')
    const client = agent()
    const oldLogin = await post(client, 'maintenance/login', { username: existing.id, password: oldPassword }).expect(200)
    await markBound(existing.id, account.id, 'cutover')
    await post(client, 'maintenance/login', { username: existing.id, password: oldPassword }).expect(401)
    await client.get('/api/maintenance/me').set('Authorization', 'Bearer ' + oldLogin.body.token).expect(401)
    await post(client, 'maintenance/login', { username: notYet.id, password: oldPassword }).expect(200)
    await post(client, 'auth/login', { username: account.username, password }).expect(200)
    const login = await post(client, 'maintenance/auth/login', { username: account.username, password }).expect(200)
    expect(login.body.data).toMatchObject({ id: existing.id, username: account.username, sites: ['注塑', '压铸'] })
    expect(login.body.data).not.toHaveProperty('token')
    expect(login.headers['set-cookie'][0]).toContain('HttpOnly')
    await client.get('/api/maintenance/me').set('Authorization', 'Bearer ' + oldLogin.body.token).expect(401)
    await client.get('/api/maintenance/auth/me').expect(200)
    await post(client, 'maintenance/auth/logout').expect(200)
    await client.get('/api/auth/me').expect(200)
    await client.get('/api/maintenance/auth/me').expect(401)
    const compat = await post(client, 'maintenance/login', { username: account.username, password }).expect(200)
    await agent().get('/api/maintenance/auth/me').set('Authorization', 'Bearer ' + compat.body.token).expect(401)
    await client.post('/api/maintenance/auth/login').set('Origin', 'https://other.example.test').send({ username: account.username, password }).expect(403)
    await post(client, 'auth/change-password', { oldPassword: password, newPassword: 'changed-master-credential' }).expect(200)
    await agent().get('/api/maintenance/me').set('Authorization', 'Bearer ' + compat.body.token).expect(401)
  })

  it('revokedSiteCannotReadOrWrite', async () => {
    const existing = await personnel('site-member')
    const account = await master('site-master')
    const login = await post(agent(), 'maintenance/login', { username: existing.id, password: oldPassword }).expect(200)
    const bearer = 'Bearer ' + login.body.token
    await prisma.maintenanceAccount.update({ where: { id: existing.id }, data: {
      payload: { ...existing.payload, admin: true, siteScopeExplicit: true, sites: ['注塑'] },
    } })
    const client = agent()
    const path = '/api/maintenance/repairs'
    await client.get(path + '?site=注塑').set('Authorization', bearer).expect(200)
    await client.get(path + '?site=压铸').set('Authorization', bearer).expect(403)
    await client.get('/api/maintenance/export.csv?site=压铸').set('Authorization', bearer).expect(403)
    await markBound(existing.id, account.id, 'site-cutover')
    await post(client, 'maintenance/auth/login', { username: account.username, password }).expect(200)
    const orderId = prefix + 'other-site-order'
    await prisma.maintenanceOrder.create({ data: { id: orderId, payload: { id: orderId, site: '压铸', no: 'SITE-TEST' } as Prisma.InputJsonObject } })
    await client.get(path + '/' + orderId + '?site=压铸').expect(403)
    await client.put(path + '/' + orderId + '?site=压铸').set('Origin', origin).send({ defect: '不应保存' }).expect(403)
    await client.put(path + '/' + orderId).set('Origin', origin).send({ defect: '不应保存' }).expect(404)
    for (const action of ['claim', 'urge', 'accept']) {
      await client.post(path + '/' + orderId + '/' + action + '?site=注塑')
        .set('Origin', origin).send({ result: '合格' }).expect(404)
    }
    await client.delete(path + '/' + orderId).set('Origin', origin).expect(404)
    const stored = await prisma.maintenanceOrder.findUniqueOrThrow({ where: { id: orderId } })
    expect(stored.payload).toEqual({ id: orderId, site: '压铸', no: 'SITE-TEST' })
    expect(stored.deletedAt).toBeNull()
    await prisma.maintenanceAccount.update({ where: { id: existing.id }, data: {
      payload: { ...existing.payload, siteScopeExplicit: true, sites: [] },
    } })
    const blocked = await client.get('/api/maintenance/bootstrap?site=注塑').expect(403)
    expect(blocked.body).toMatchObject({ code: 'MAINTENANCE_ACCESS_REVOKED' })
  })

  it('blocksUnverifiedOrStaleBatch', async () => {
    const one = await personnel('ident-first')
    const two = await personnel('ident-second')
    const target = await master('ident-master')
    const operator = await master('ident-operator', { canManageCredentials: true })
    const service = app.get(MaintenanceIdentityService)
    const ids = [one.id, two.id]
    const reviewed = await service.review(ids)
    expect(reviewed).toHaveLength(2)
    expect(reviewed.every(row => row.status === 'LEGACY' && row.candidates.some(({ id }) => id === target.id))).toBe(true)
    expect(JSON.stringify(reviewed)).not.toMatch(/passwordHash|legacySalt|token/)
    expect(await prisma.maintenanceIdentity.count({ where: { maintenanceAccountId: { in: ids } } })).toBe(0)
    const entries: ApprovedBatch['entries'] = reviewed.map(row => ({ maintenanceAccountId: row.id,
      fingerprint: row.fingerprint, decision: { kind: 'bind', userId: target.id, evidenceRef: 'synthetic-review' } }))
    const manifest = { batchId: prefix + 'blocked', approverId: operator.id, ids, entries }
    await expect(service.apply({ ...manifest, entries: entries.slice(0, 1) }, new Map())).rejects.toHaveProperty('status', 400)
    await expect(service.apply(manifest, new Map())).rejects.toHaveProperty('status', 409)
    await prisma.maintenanceAccount.update({ where: { id: one.id }, data: { payload: { ...one.payload, sites: ['压铸'] } } })
    await expect(service.apply({ ...manifest, ids: [one.id], entries: entries.filter(row => row.maintenanceAccountId === one.id) }, new Map()))
      .rejects.toHaveProperty('status', 409)
    expect(await prisma.maintenanceIdentity.count({ where: { maintenanceAccountId: { in: ids } } })).toBe(0)
  })

  it('requires remediation or freeze for duplicate employee numbers and disabled primary identities', async () => {
    const duplicateA = await personnel('dup-a')
    const duplicateB = await personnel('dup-b')
    const disabledMatch = await personnel('disabled-match')
    const operator = await master('conflict-operator', { canManageCredentials: true })
    const empNo = prefix + '-dup'
    for (const row of [duplicateA, duplicateB]) {
      await prisma.maintenanceAccount.update({ where: { id: row.id }, data: { payload: { ...row.payload, empNo } } })
    }
    const disabledEmpNo = prefix + '-disabled'
    await prisma.maintenanceAccount.update({ where: { id: disabledMatch.id }, data: {
      payload: { ...disabledMatch.payload, empNo: disabledEmpNo, name: '停用核验夹具' },
    } })
    await master('disabled-primary', { displayName: '停用核验夹具', employeeNo: disabledEmpNo, enabled: false })
    const service = app.get(MaintenanceIdentityService)
    for (const row of [duplicateA, disabledMatch]) {
      const [review] = await service.review([row.id])
      const entries: ApprovedBatch['entries'] = [{ maintenanceAccountId: row.id, fingerprint: review.fingerprint,
        decision: { kind: 'create', username: row.id + '-new', evidenceRef: 'synthetic-review' } }]
      await expect(service.apply({ batchId: row.id + '-review', approverId: operator.id, entries, ids: [row.id] },
        new Map([[row.id, 'one-use-secret']]))).rejects.toHaveProperty('status', 409)
      expect(await prisma.maintenanceIdentity.findUnique({ where: { maintenanceAccountId: row.id } })).toBeNull()
    }
  })

  it('replayDoesNotRewriteIdentity', async () => {
    const existing = await personnel('replay-legacy')
    const only = await personnel('replay-only')
    const target = await master('replay-master')
    const operator = await master('replay-operator', { canManageCredentials: true })
    const priorOrder = await prisma.maintenanceOrder.create({ data: { id: prefix + 'replay-order', payload: {
      id: prefix + 'replay-order', site: '注塑', reporter: existing.payload.name,
      log: [{ by: existing.payload.name, action: '开单' }],
    } } })
    const priorAttendance = await prisma.maintenanceAttendance.create({ data: {
      month: prefix + 'replay-attendance', payload: { people: [{ id: existing.id, name: existing.payload.name, days: 21 }] },
    } })
    const priorAudit = await prisma.auditLog.create({ data: { entity: 'maintenanceOrder', entityId: priorOrder.id,
      actorName: existing.payload.name, action: 'create', changes: { reporterId: existing.id },
    } })
    const legacy = await post(agent(), 'maintenance/login', { username: existing.id, password: oldPassword }).expect(200)
    const service = app.get(MaintenanceIdentityService)
    const ids = [existing.id, only.id]
    const reviewed = await service.review(ids)
    const newName = prefix + 'replay-new'
    const entries: ApprovedBatch['entries'] = reviewed.map(row => ({ maintenanceAccountId: row.id, fingerprint: row.fingerprint,
      decision: row.id === existing.id ? { kind: 'bind', userId: target.id, evidenceRef: 'verified-one' }
        : { kind: 'create', username: newName, evidenceRef: 'verified-two' } }))
    const manifest = { batchId: prefix + 'applied', approverId: operator.id, ids, entries }
    const temp = 'one-use-secret'
    const result = await service.apply(manifest, new Map([[only.id, temp]]))
    expect(result.status).toBe('applied')
    const { passwordHash: _removed, ...personnelWithoutCredential } = existing.payload
    expect((await prisma.maintenanceAccount.findUniqueOrThrow({ where: { id: existing.id } })).payload).toEqual(personnelWithoutCredential)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: target.id } })).passwordHash).toBe(target.passwordHash)
    expect(await prisma.maintenanceSession.count({ where: { digest: createHash('sha256').update(legacy.body.token).digest('hex') } })).toBe(0)
    await expect(service.apply(manifest, new Map())).resolves.toEqual({ ...result, status: 'already-applied' })
    expect(await prisma.maintenanceOrder.findUniqueOrThrow({ where: { id: priorOrder.id } })).toEqual(priorOrder)
    expect(await prisma.maintenanceAttendance.findUniqueOrThrow({ where: { month: priorAttendance.month } })).toEqual(priorAttendance)
    expect(await prisma.auditLog.findUniqueOrThrow({ where: { id: priorAudit.id } })).toEqual(priorAudit)
    expect(await prisma.auditLog.count({ where: { entity: 'maintenanceIdentity', entityId: existing.id, action: 'bind' } })).toBe(1)
    await expect(service.apply({ ...manifest, entries: entries.map(entry => ({ ...entry, decision: { kind: 'freeze', reason: 'other' } })) }, new Map()))
      .rejects.toHaveProperty('status', 409)
    const cookie = agent()
    await post(cookie, 'auth/login', { username: newName, password: temp }).expect(401)
    await post(cookie, 'maintenance/auth/login', { username: newName, password: temp }).expect(200)
    await cookie.get('/api/maintenance/bootstrap?site=注塑').expect(403)
    await post(agent(), 'maintenance/auth/login', { username: newName, password: temp }).expect(401)
    await post(cookie, 'maintenance/auth/change-password', { oldPassword: temp, newPassword: 'maintenance-new' }).expect(200)
    await cookie.get('/api/maintenance/auth/me').expect(401)
    await post(cookie, 'maintenance/auth/login', { username: newName, password: 'maintenance-new' }).expect(200)
  })

  it('freezes the maintenance identity without ending the new-mold session', async () => {
    const existing = await personnel('freeze-personnel')
    const target = await master('freeze-primary')
    const operator = await master('freeze-operator', { canManageCredentials: true })
    await markBound(existing.id, target.id, 'freeze-initial')
    const client = agent()
    const credentials = { username: target.username, password }
    await post(client, 'auth/login', credentials).expect(200)
    await post(client, 'maintenance/auth/login', credentials).expect(200)
    const { body } = await post(client, 'maintenance/login', credentials).expect(200)
    const service = app.get(MaintenanceIdentityService)
    const ids = [existing.id]
    const [review] = await service.review(ids)
    await service.apply({ ids, batchId: prefix + 'freeze', approverId: operator.id, entries: [{
      maintenanceAccountId: existing.id, fingerprint: review.fingerprint, decision: { kind: 'freeze', reason: 'synthetic-review' },
    }] }, new Map(), true)
    await client.get('/api/auth/me').expect(200)
    await client.get('/api/maintenance/auth/me').expect(401)
    await client.get('/api/maintenance/me').set('Authorization', 'Bearer ' + body.token).expect(401)
    await post(client, 'maintenance/login', { username: existing.id, password: oldPassword }).expect(401)
    expect(await prisma.maintenanceIdentity.findUnique({ where: { maintenanceAccountId: existing.id } }))
      .toMatchObject({ userId: target.id, status: 'FROZEN' })
  })

  it('replacementCannotCrossCutover', async () => {
    const existing = await personnel('import-personnel')
    const target = await master('import-primary')
    await markBound(existing.id, target.id, 'import-cutover')
    const writeBackup = vi.fn(async () => { throw new Error('测试禁止实际替换隔离库') })
    await expect(app.get(MaintenanceRepository).import('test', { users: [], repairs: [], attendance: {} },
      { mode: 'replace', writeBackup })).rejects.toThrow('禁止全量替换')
    const input = await readLegacySnapshot(resolve('test/fixtures/legacy-synthetic.json'))
    await expect(importLegacy(prisma, { ...input, mode: 'replace', asOf: '2026-12-16', replacement: { password, writeBackup } }))
      .rejects.toThrow('禁止全量替换')
    expect(writeBackup).not.toHaveBeenCalled()
    expect(await prisma.maintenanceIdentity.count({ where: { userId: target.id } })).toBe(1)
  })
})
