import 'reflect-metadata'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import type { INestApplication } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import bcrypt from 'bcryptjs'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { AppModule } from '@/app.module'
import { PrismaService } from '@/common/prisma/prisma.service'
import { configureApp } from '@/configure-app'
import { AuthModule } from '@/modules/auth/auth.module'
import { AuthService } from '@/modules/auth/auth.service'
import { CredentialService } from '@/modules/auth/credential.service'
import type { SessionAudience } from '@/generated/prisma/client'

describe('统一凭据与平台会话', () => {
  const prefix = randomUUID()
  const origin = 'http://localhost:5173'
  const password = 'initial-credential'
  const temporaryPassword = 'temporary-credential'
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
      const where = { username: { startsWith: prefix } }
      const accounts = await prisma.user.findMany({ where, select: { id: true } })
      await prisma.auditLog.deleteMany({ where: { entity: 'user', entityId: { in: accounts.map(({ id }) => id) } } })
      await prisma.user.deleteMany({ where })
    }
    await app?.close()
  })

  async function user(name: string, flags: { admin?: boolean; canManageCredentials?: boolean; mustChangePassword?: boolean; moldAccess?: boolean } = {}) {
    return prisma.user.create({ data: { ...flags, username: prefix + name, displayName: name, passwordHash: await bcrypt.hash(password, 4) } })
  }

  const agent = () => request.agent(app.getHttpServer())
  const login = (client: ReturnType<typeof agent>, username: string, supplied = password) =>
    client.post('/api/auth/login').set('Origin', origin).send({ username, password: supplied })
  const reset = (client: ReturnType<typeof agent>, userId: string) =>
    client.post(`/api/users/${userId}/reset-password`).set('Origin', origin).send({ temporaryPassword })

  async function session(userId: string, audience: SessionAudience) {
    const digest = createHash('sha256').update(randomBytes(32)).digest('hex')
    await prisma.session.create({ data: { digest, audience, userId, expiresAt: new Date(Date.now() + 60_000) } })
    return digest
  }

  it('sessionAudienceAndLogoutAreIsolated', async () => {
    const account = await user('three-audiences')
    const client = agent()
    const maintenance = await session(account.id, 'MAINTENANCE_COOKIE')
    const compat = await session(account.id, 'MAINTENANCE_LEGACY_BEARER')
    const auth = app.get(AuthService)
    await expect(auth.session('MOLD_COOKIE', maintenance)).rejects.toHaveProperty('status', 401)
    await login(client, account.username).expect(200)
    await client.post('/api/auth/logout').set('Origin', origin).expect(200)
    expect((await prisma.session.findMany({ where: { userId: account.id }, select: { digest: true } })).map(x => x.digest))
      .toEqual(expect.arrayContaining([maintenance, compat]))
    await login(client, account.username).expect(200)
    await client.post('/api/auth/change-password').set('Origin', origin)
      .send({ oldPassword: password, newPassword: 'new-credential' }).expect(200)
    expect(await prisma.session.count({ where: { userId: account.id } })).toBe(0)
    for (const audience of ['MOLD_COOKIE', 'MAINTENANCE_COOKIE', 'MAINTENANCE_LEGACY_BEARER'] as const) await session(account.id, audience)
    const operator = await user('enable-operator', { canManageCredentials: true })
    await auth.setAccountEnabled(operator.id, account.id, false)
    await auth.setAccountEnabled(operator.id, account.id, true)
    expect(await prisma.session.count({ where: { userId: account.id } })).toBe(0)
  })

  it('requires an explicit credentials capability at the time of a reset', async () => {
    const target = await user('reset-target', { moldAccess: false })
    const oldCookie = await session(target.id, 'MAINTENANCE_COOKIE')
    const oldCompat = await session(target.id, 'MAINTENANCE_LEGACY_BEARER')
    const admin = await user('admin-only', { admin: true })
    const firstLogin = await user('unconfirmed-operator', { canManageCredentials: true, mustChangePassword: true })
    const adminAgent = agent()
    const firstAgent = agent()
    await login(adminAgent, admin.username).expect(200)
    await reset(adminAgent, target.id).expect(403)
    await login(firstAgent, firstLogin.username).expect(200)
    await reset(firstAgent, target.id).expect(403)
    const operator = await user('credential-operator', { canManageCredentials: true })
    const client = agent()
    await login(client, operator.username).expect(200)
    await reset(client, target.id).expect(200)
    expect(await prisma.session.count({ where: { digest: { in: [oldCookie, oldCompat] } } })).toBe(0)
    expect(await prisma.auditLog.count({ where: { entityId: target.id, action: 'resetPassword', actorId: operator.id } })).toBe(1)
    await prisma.user.update({ where: { id: operator.id }, data: { canManageCredentials: false } })
    await reset(client, target.id).expect(403)
    await prisma.session.updateMany({ where: { userId: operator.id }, data: { expiresAt: new Date(0) } })
    await reset(client, target.id).expect(401)
  })

  it('credentialMutationSerializesWithLogin', async () => {
    const operator = await user('concurrent-operator', { admin: true, canManageCredentials: true })
    const account = await user('concurrent-account')
    const operatorAgent = agent()
    await login(operatorAgent, operator.username).expect(200)
    const old = agent()
    await login(old, account.username).expect(200)
    const credentials = app.select(AuthModule).get(CredentialService, { strict: true })
    const verify = credentials.verify.bind(credentials)
    const entered = Promise.withResolvers<void>()
    const resume = Promise.withResolvers<void>()
    const spy = vi.spyOn(credentials, 'verify').mockImplementationOnce(async (...args) => {
      const matches = await verify(...args)
      entered.resolve()
      await resume.promise
      return matches
    })
    const stale = login(agent(), account.username).then(response => response.status)
    try {
      await Promise.race([entered.promise, stale.then(() => { throw new Error('登录未进入验证屏障') })])
      await reset(operatorAgent, account.id).expect(200)
    } finally {
      resume.resolve()
      spy.mockRestore()
    }
    expect(await stale).toBe(401)
    await old.get('/api/auth/me').expect(401)
    await prisma.user.update({ where: { id: account.id }, data: { moldAccess: false } })
    await login(agent(), account.username, temporaryPassword).expect(401)
    await prisma.user.update({ where: { id: account.id }, data: { moldAccess: true } })
    const attempts = await Promise.all([login(agent(), account.username, temporaryPassword), login(agent(), account.username, temporaryPassword)])
    expect(attempts.map(x => x.status).sort()).toEqual([200, 401])
  })
})
