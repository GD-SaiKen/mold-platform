import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import type { INestApplication } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import bcrypt from 'bcryptjs'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AppModule } from '@/app.module'
import { PrismaService } from '@/common/prisma/prisma.service'
import { configureApp } from '@/configure-app'

describe('mold HTTP contract', () => {
  const key = randomUUID()
  const origin = 'http://localhost:5173'
  let app: INestApplication
  let prisma: PrismaService
  let admin: Awaited<ReturnType<typeof account>>
  let assignee: Awaited<ReturnType<typeof account>>

  async function account(role: string, admin = false, fieldGrants = {}) {
    const password = 'synthetic-credential'
    const user = await prisma.user.create({
      data: { username: key + role, displayName: role, roles: ['模钳工'], admin,
        passwordHash: await bcrypt.hash(password, 4), fieldGrants },
    })
    const agent = request.agent(app.getHttpServer())
    await agent.post('/api/auth/login').set('Origin', origin).send({ username: user.username, password }).expect(200)
    return { agent, id: user.id }
  }

  beforeAll(async () => {
    const testing = await Test.createTestingModule({ imports: [AppModule] }).compile()
    app = testing.createNestApplication()
    configureApp(app)
    await app.init()
    prisma = app.get(PrismaService)
    admin = await account('admin', true)
    assignee = await account('assignee', false, { S30: ['progress'] })
  })

  afterAll(async () => {
    if (prisma) await prisma.mold.deleteMany({ where: { code: { startsWith: key } } })
    await prisma?.user.deleteMany({ where: { username: { startsWith: key } } })
    await app?.close()
  })

  it('creates 21 ordered stages and includes assigned molds in my tasks', async () => {
    const input = { code: key + 'stages', species: '测试机种', assignments: [{ role: '模钳工', userId: assignee.id }] }
    const { body } = await admin.agent.post('/api/molds').set('Origin', origin).send(input).expect(200)
    const url = '/api/molds/' + body.data.id
    expect(body.data.stages).toHaveLength(21)
    expect(body.data.stages[9].code).toBe('S60')
    const mine = await assignee.agent.get('/api/molds').query({ mine: true, q: input.code }).expect(200)
    expect(mine.body.data.total).toBe(1)
    const detail = await assignee.agent.get(url).expect(200)
    expect(detail.body.data.stages.find((item: { code: string }) => item.code === 'S31').writableFields).toEqual([])
    await admin.agent.post('/api/molds').set('Origin', origin).send(input).expect(409)
    await admin.agent.delete(url).set('Origin', origin).send({ version: body.data.version }).expect(200)
    await assignee.agent.get(url).expect(404)
    await admin.agent.post('/api/molds').set('Origin', origin).send(input).expect(409)
  })

  it('rejects mixed writable and forbidden fields atomically and resolves concurrent updates', async () => {
    const { body } = await admin.agent.post('/api/molds').set('Origin', origin)
      .send({ code: key + 'patch', species: '测试机种' }).expect(200)
    const url = '/api/molds/' + body.data.id
    const stage = body.data.stages.find((item: { code: string }) => item.code === 'S30')
    const stagePath = url + '/stages/S30'
    await assignee.agent.patch(stagePath).set('Origin', origin)
      .send({ version: stage.version, progress: 20, planDate: '2026-12-10' }).expect(403)
    const untouched = await assignee.agent.get(url).expect(200)
    expect(untouched.body.data.stages.find((item: { code: string }) => item.code === 'S30'))
      .toMatchObject({ progress: 0, version: stage.version })
    expect(await prisma.auditLog.count({ where: { entityId: stage.id } })).toBe(0)
    const results = await Promise.all([20, 30].map((progress) =>
      assignee.agent.patch(stagePath).set('Origin', origin).send({ version: stage.version, progress }),
    ))
    expect(results.map((result) => result.status).sort()).toEqual([200, 409])
    expect(await prisma.auditLog.count({ where: { entityId: stage.id } })).toBe(1)
  })
})
