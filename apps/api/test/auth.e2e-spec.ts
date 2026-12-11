import 'reflect-metadata'
import { createHash, randomUUID } from 'node:crypto'
import type { INestApplication } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import bcrypt from 'bcryptjs'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AppModule } from '@/app.module'
import { PrismaService } from '@/common/prisma/prisma.service'
import { configureApp } from '@/configure-app'

describe('account HTTP contract', () => {
  let app: INestApplication
  let prisma: PrismaService
  const id = randomUUID()
  const origin = 'http://localhost:5173'

  beforeAll(async () => {
    if (!process.env.TEST_DATABASE_URL) throw new Error('TEST_DATABASE_URL is required')
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile()
    app = module.createNestApplication()
    configureApp(app)
    await app.init()
    prisma = app.get(PrismaService)
  })

  afterAll(async () => {
    await prisma?.user.deleteMany({ where: { username: { startsWith: id } } })
    await app?.close()
  })

  async function user(suffix: string, admin = false, legacy = false, password = 'initial-credential') {
    const salt = 'synthetic-salt'
    return prisma.user.create({
      data: {
        username: id + suffix,
        displayName: suffix,
        admin,
        passwordHash: legacy
          ? createHash('sha256').update(salt + ':' + password).digest('hex')
          : await bcrypt.hash(password, 4),
        legacySalt: legacy ? salt : null,
      },
    })
  }

  const login = (agent: ReturnType<typeof request.agent>, username: string, password = 'initial-credential') =>
    agent.post('/api/auth/login').set('Origin', origin).send({ username, password })

  it('upgrades a legacy credential after successful verification', async () => {
    const account = await user('legacy', false, true)
    const response = await login(request.agent(app.getHttpServer()), account.username).expect(200)
    expect(response.body.data).toMatchObject({ id: account.id })
    expect(response.body.data).not.toHaveProperty('passwordHash')
    expect(response.headers['set-cookie'][0]).toMatch(/HttpOnly/)
    const stored = await prisma.user.findUniqueOrThrow({ where: { id: account.id } })
    expect(stored.legacySalt).toBeNull()
    expect(await bcrypt.compare('initial-credential', stored.passwordHash)).toBe(true)
  })

  it('retains the full legacy password even when it exceeds bcrypt input size', async () => {
    const prefix = 'x'.repeat(72)
    const account = await user('long-legacy', false, true, prefix + 'original')
    const agent = request.agent(app.getHttpServer())
    await login(agent, account.username, prefix + 'original').expect(200)
    await login(agent, account.username, prefix + 'different').expect(401)
    await login(agent, account.username, prefix + 'original').expect(200)
  })

  it('consumes temporary passwords once and revokes sessions on reset, change, and logout', async () => {
    const admin = await user('admin', true)
    const member = await user('member')
    const normal = request.agent(app.getHttpServer())
    const operator = request.agent(app.getHttpServer())
    const temporary = request.agent(app.getHttpServer())
    await login(normal, member.username).expect(200)
    await normal.get('/api/users/permissions').expect(403)
    await login(operator, admin.username).expect(200)
    await operator.post('/api/users/' + member.id + '/reset-password')
      .set('Origin', origin).send({ temporaryPassword: 'temporary-secret' }).expect(200)
    await normal.get('/api/auth/me').expect(401)
    await login(temporary, member.username, 'temporary-secret').expect(200)
    await temporary.get('/api/users/options').expect(403)
    await login(normal, member.username, 'temporary-secret').expect(401)
    await temporary.post('/api/auth/change-password').set('Origin', origin)
      .send({ oldPassword: 'temporary-secret', newPassword: 'changed-credential' }).expect(200)
    await temporary.get('/api/auth/me').expect(401)
    await login(normal, member.username, 'changed-credential').expect(200)
    await normal.post('/api/auth/logout').set('Origin', origin).expect(200)
    await normal.get('/api/auth/me').expect(401)
  })
})
