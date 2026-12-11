import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import type { INestApplication } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import bcrypt from 'bcryptjs'
import request from 'supertest'
import { vi } from 'vitest'
import { AppModule } from '@/app.module'
import { PrismaService } from '@/common/prisma/prisma.service'
import { configureApp } from '@/configure-app'

export async function agentFixture() {
  const key = randomUUID()
  const issuer = 'https://accounts.example.test'
  const publicOrigin = 'https://mold.example.test'
  const cookieOrigin = 'http://localhost:5173'
  const scopes = new Map<string, string>()
  vi.stubEnv('MCP_PUBLIC_ORIGIN', publicOrigin)
  vi.stubEnv('MCP_OAUTH_ISSUER', issuer)
  vi.stubEnv('MCP_OAUTH_INTROSPECTION_URL', issuer + '/introspect')
  vi.stubEnv('MCP_OAUTH_INTROSPECTION_CLIENT_ID', 'test-client')
  vi.stubEnv('MCP_OAUTH_INTROSPECTION_CLIENT_SECRET', 'test-secret')
  vi.stubEnv('APP_ORIGIN', cookieOrigin)
  vi.stubEnv('MCP_WATCH_WORKER_INTERVAL_MS', '0')
  const realFetch = globalThis.fetch
  vi.stubGlobal('fetch', async (url: string | URL | Request, init?: RequestInit) => {
    if (String(url) !== issuer + '/introspect') return realFetch(url, init)
    const sub = (init?.body as URLSearchParams).get('token') ?? ''
    return Response.json({ active: scopes.has(sub), iss: issuer, aud: publicOrigin + '/api/mcp', sub,
      exp: Math.floor(Date.now() / 1000) + 3600, scope: scopes.get(sub) })
  })
  const testing = await Test.createTestingModule({ imports: [AppModule] }).compile()
  const app: INestApplication = testing.createNestApplication()
  configureApp(app)
  await app.init()
  const prisma = app.get(PrismaService)

  async function account(role: string, admin = false, fieldGrants = {}) {
    const password = 'synthetic-password'
    const user = await prisma.user.create({ data: {
      username: key + role, displayName: role, admin, fieldGrants, passwordHash: await bcrypt.hash(password, 4),
    } })
    const token = randomUUID()
    scopes.set(token, 'molds:read molds:propose molds:watch')
    await prisma.mcpIdentity.create({ data: { issuer, subject: token, userId: user.id } })
    const agent = request.agent(app.getHttpServer())
    await agent.post('/api/auth/login').set('Origin', cookieOrigin).send({ username: user.username, password }).expect(200)
    return { id: user.id, agent, token }
  }

  async function mold(owner: Awaited<ReturnType<typeof account>>, suffix: string, values: Record<string, unknown> = {}) {
    const result = await owner.agent.post('/api/molds').set('Origin', cookieOrigin)
      .send({ code: key + suffix, species: key + 'model', ...values }).expect(200)
    return result.body.data
  }

  async function rpc(token: string, method: string, params: unknown = {}) {
    const response = await request(app.getHttpServer()).post('/api/mcp')
      .set('Authorization', 'Bearer ' + token).set('Accept', 'application/json, text/event-stream')
      .set('MCP-Protocol-Version', '2025-11-25')
      .send({ jsonrpc: '2.0', id: 1, method, params }).expect(200)
    if (response.body.error) throw new Error(JSON.stringify(response.body.error))
    return response.body.result
  }

  async function tool(token: string, name: string, args: unknown) {
    const result = await rpc(token, 'tools/call', { name, arguments: args })
    if (!result.isError) return result.structuredContent
    const message = result.content[0].text
    return { error: message.startsWith('{') ? JSON.parse(message) : { code: 'bad_request', message } }
  }

  async function close() {
    await prisma.mold.deleteMany({ where: { code: { startsWith: key } } })
    const users = await prisma.user.findMany({ where: { username: { startsWith: key } }, select: { id: true } })
    await prisma.auditLog.deleteMany({ where: { actorId: { in: users.map(({ id }) => id) } } })
    await prisma.user.deleteMany({ where: { username: { startsWith: key } } })
    await app.close()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  }
  return { app, prisma, key, publicOrigin, cookieOrigin, scopes, account, mold, rpc, tool, close }
}
