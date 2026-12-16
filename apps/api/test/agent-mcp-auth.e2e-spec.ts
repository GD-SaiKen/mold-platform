import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import type { INestApplication } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import bcrypt from 'bcryptjs'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { AppModule } from '@/app.module'
import { PrismaService } from '@/common/prisma/prisma.service'
import { configureApp } from '@/configure-app'

describe('Agent MCP authentication', () => {
  const key = randomUUID()
  const publicOrigin = 'https://mold.example.test'
  const issuer = 'https://accounts.example.test'
  const cookieOrigin = 'http://localhost:5173'
  const resourcePath = '/.well-known/oauth-protected-resource/api/mcp'
  let app: INestApplication
  let prisma: PrismaService
  const claims = { active: true, iss: issuer, aud: publicOrigin + '/api/mcp', sub: key,
    exp: Math.floor(Date.now() / 1000) + 3600, scope: 'molds:read' }

  beforeAll(async () => {
    vi.stubEnv('MCP_PUBLIC_ORIGIN', publicOrigin)
    vi.stubEnv('MCP_OAUTH_ISSUER', issuer)
    vi.stubEnv('MCP_OAUTH_INTROSPECTION_URL', issuer + '/introspect')
    vi.stubEnv('MCP_OAUTH_INTROSPECTION_CLIENT_ID', 'synthetic-api')
    vi.stubEnv('MCP_OAUTH_INTROSPECTION_CLIENT_SECRET', 'synthetic-secret')
    vi.stubEnv('APP_ORIGIN', cookieOrigin)
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
      const token = (init?.body as URLSearchParams).get('token')
      return Response.json({
        ...claims,
        active: token !== 'revoked',
        aud: token === 'audience' ? 'https://wrong.example.test' : claims.aud,
        sub: token === 'unbound' ? 'unknown' : claims.sub,
      })
    }))
    const testing = await Test.createTestingModule({ imports: [AppModule] }).compile()
    app = testing.createNestApplication()
    configureApp(app)
    await app.init()
    prisma = app.get(PrismaService)
  })

  afterAll(async () => {
    await prisma?.auditLog.deleteMany({ where: { entity: 'mcpIdentity', changes: { path: ['subject'], equals: key } } })
    await prisma?.user.deleteMany({ where: { username: { startsWith: key } } })
    await app?.close()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  function initialize(token?: string, origin?: string) {
    const call = request(app.getHttpServer()).post('/api/mcp')
      .set('Accept', 'application/json, text/event-stream')
    if (token) call.set('Authorization', 'Bearer ' + token)
    if (origin) call.set('Origin', origin)
    return call.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {
      protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' },
    } })
  }

  async function signIn(role: string, admin = false) {
    const password = 'synthetic-credential'
    const user = await prisma.user.create({ data: {
      username: key + role, displayName: role, admin, passwordHash: await bcrypt.hash(password, 4),
    } })
    const agent = request.agent(app.getHttpServer())
    await agent.post('/api/auth/login').set('Origin', cookieOrigin).send({ username: user.username, password }).expect(200)
    return { agent, user }
  }

  it('discovers protected resource metadata and initializes with an administrator-enrolled identity', async () => {
    const metadata = await request(app.getHttpServer()).get(resourcePath).expect(200)
    expect(metadata.body).toMatchObject({ resource: claims.aud, authorization_servers: [issuer] })
    expect(metadata.body).not.toHaveProperty('data')
    const unauthenticated = await initialize().expect(401)
    expect(unauthenticated.headers['www-authenticate']).toContain(publicOrigin + resourcePath)
    await initialize('valid', 'https://wrong.example.test').expect(403)

    const admin = await signIn('admin', true)
    const member = await signIn('member')
    const bind = { issuer, subject: key, userId: member.user.id }
    await member.agent.post('/api/agent/mcp-identities').set('Origin', cookieOrigin).send(bind).expect(403)
    await admin.agent.post('/api/agent/mcp-identities').set('Origin', cookieOrigin).send(bind).expect(200)
    await admin.agent.post('/api/agent/mcp-identities').set('Origin', cookieOrigin)
      .send({ ...bind, userId: admin.user.id }).expect(409)

    const response = await initialize('valid').expect(200)
    expect(response.body).toMatchObject({
      jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-11-25', serverInfo: { name: 'mold-platform' } },
    })
    await request(app.getHttpServer()).get('/api/mcp').set('Authorization', 'Bearer valid')
      .set('Accept', 'text/event-stream').timeout({ response: 1200, deadline: 1800 }).expect('Allow', 'POST').expect(405)
    const malformed = await request(app.getHttpServer()).post('/api/mcp')
      .set('Accept', 'application/json, text/event-stream').set('Authorization', 'Bearer valid')
      .type('json').send('{"jsonrpc":').expect(400)
    expect(malformed.body).toMatchObject({ jsonrpc: '2.0', id: null, error: { code: -32700 } })
    const listed = await request(app.getHttpServer()).post('/api/mcp')
      .set('Accept', 'application/json, text/event-stream').set('Authorization', 'Bearer valid')
      .set('MCP-Protocol-Version', response.body.result.protocolVersion)
      .send({ jsonrpc: '2.0', id: 2, method: 'tools/list' }).expect(200)
    expect(listed.body.result.tools).toEqual(expect.any(Array))

    for (const token of ['audience', 'unbound', 'revoked']) await initialize(token).expect(401)
    await prisma.user.update({ where: { id: member.user.id }, data: { mustChangePassword: true } })
    await initialize('valid').expect(403)
    await prisma.user.update({ where: { id: member.user.id }, data: { moldAccess: false, mustChangePassword: false } })
    await initialize('valid').expect(401)
    await admin.agent.post('/api/agent/mcp-identities').set('Origin', cookieOrigin)
      .send({ ...bind, subject: key + '-maintenance' }).expect(400)
    await prisma.user.update({ where: { id: member.user.id }, data: { enabled: false } })
    await initialize('valid').expect(401)
  })
})
