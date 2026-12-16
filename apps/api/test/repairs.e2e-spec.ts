import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import type { INestApplication } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import bcrypt from 'bcryptjs'
import request from 'supertest'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { AppModule } from '@/app.module'
import { PrismaService } from '@/common/prisma/prisma.service'
import { configureApp } from '@/configure-app'

const origin = 'http://localhost:5173'
const key = randomUUID()
const password = 'synthetic-repair-password'
let app: INestApplication
let prisma: PrismaService

async function login(role: string, admin = false, repairTeam = false) {
  const user = await prisma.user.create({
    data: { username: key + role, displayName: role, admin, repairTeam, passwordHash: await bcrypt.hash(password, 4) },
  })
  const agent = request.agent(app.getHttpServer())
  await agent.post('/api/auth/login').set('Origin', origin).send({ username: user.username, password }).expect(200)
  return agent
}

beforeAll(async () => {
  const testing = await Test.createTestingModule({ imports: [AppModule] }).compile()
  app = testing.createNestApplication()
  configureApp(app)
  await app.init()
  prisma = app.get(PrismaService)
})

afterAll(async () => {
  if (prisma) {
    const rows = await prisma.repairOrder.findMany({ where: { moldNo: key }, select: { id: true } })
    await prisma.auditLog.deleteMany({ where: { entity: 'repair', entityId: { in: rows.map(({ id }) => id) } } })
    await prisma.repairOrder.deleteMany({ where: { moldNo: key, originalId: { not: null } } })
    await prisma.repairOrder.deleteMany({ where: { moldNo: key } })
    await prisma.user.deleteMany({ where: { username: { startsWith: key } } })
  }
  await app?.close()
})

it('rejects a maintenance-only account as a repair assignee', async () => {
  const admin = await login('准入管理员', true)
  const person = await prisma.user.create({ data: {
    username: key + '仅维护', displayName: '仅维护', repairTeam: true, moldAccess: false, passwordHash: await bcrypt.hash(password, 4),
  } })
  await admin.post('/api/repairs').set('Origin', origin).send({ moldNo: key, defect: '准入测试', repairerId: person.id }).expect(400)
})

it('assigns unique numbers and safely claims, progresses and links an NG order', async () => {
  const [reporter, teamA, teamB, admin] = await Promise.all([
    login('报修人'), login('钳工甲', false, true), login('钳工乙', false, true), login('管理员', true),
  ])
  const created = await Promise.all([1, 2].map((n) => reporter.post('/api/repairs').set('Origin', origin)
    .send({ moldNo: key, defect: '维修样本 ' + n }).expect(200)))
  const [order, second] = created.map(({ body }) => body.data)
  expect(order.no).not.toBe(second.no)
  expect(order.no).toMatch(/^Z\d{4}-\d{3,}$/)
  expect(order.status).toBe('待接单')
  const path = '/api/repairs/' + order.id
  const update = (agent: typeof reporter, version: number, values: Record<string, unknown>) =>
    agent.patch(path).set('Origin', origin).send({ version, ...values })
  await update(reporter, order.version, { defect: '描述补充' }).expect(200)
  const claims = await Promise.all([teamA, teamB].map((agent) => agent.post(path + '/claim').set('Origin', origin)
    .send({ version: 2 })))
  expect(claims.map(({ status }) => status).sort()).toEqual([200, 409])
  const [winner, other] = claims[0].status === 200 ? [teamA, teamB] : [teamB, teamA]
  expect((await reporter.get(path).expect(200)).body.data.status).toBe('已接单')
  await update(other, 3, { replyDate: order.openDate }).expect(403)
  await update(winner, 3, { firstReplyDate: order.openDate, partNo: '越权' }).expect(403)
  await update(winner, 3, { firstReplyDate: '2026-02-30' }).expect(400)
  expect((await reporter.get(path).expect(200)).body.data).toMatchObject({ version: 3, firstReplyDate: null })
  await update(winner, 3, { firstReplyDate: order.openDate }).expect(200)
  expect((await reporter.get(path).expect(200)).body.data.status).toBe('维修中')
  await update(winner, 4, { arriveDate: order.openDate }).expect(200)
  expect((await reporter.get(path).expect(200)).body.data.status).toBe('待试模')
  await update(reporter, 5, { trialDate: order.openDate }).expect(200)
  expect((await reporter.get(path).expect(200)).body.data.status).toBe('待确认')
  await update(reporter, 6, { confirmDate: order.openDate, result: 'NG' }).expect(200)
  expect((await reporter.get(path).expect(200)).body.data.status).toBe('待返修')
  const reworks = await Promise.all([admin, winner].map((agent) => agent.post(path + '/rework').set('Origin', origin)
    .send({ version: 7 })))
  expect(reworks.map(({ status }) => status).sort()).toEqual([200, 409])
  const rework = reworks.find(({ status }) => status === 200)!.body.data
  expect(rework).toMatchObject({ moldNo: key, status: '待接单', original: { id: order.id } })
  expect(await prisma.auditLog.count({ where: { entityId: order.id, action: 'claim' } })).toBe(1)
  expect(await prisma.auditLog.count({ where: { entityId: order.id, action: 'rework' } })).toBe(1)
  await admin.delete(path).set('Origin', origin).send({ version: 8 }).expect(409)
  await admin.delete('/api/repairs/' + second.id).set('Origin', origin).send({ version: 1 }).expect(200)
  await reporter.get('/api/repairs/' + second.id).expect(404)
})
