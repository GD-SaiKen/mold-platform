/**
 * @file PostgreSQL 连接恢复验收
 * @description 通过本机转发延迟测试库的首次握手和恢复
 * @author Codex
 * @date 2026-12-16
 */
import type { INestApplication } from '@nestjs/common'
import type { AddressInfo, Socket } from 'node:net'

import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createConnection, createServer } from 'node:net'

import { Test } from '@nestjs/testing'
import bcrypt from 'bcryptjs'
import request from 'supertest'
import { describe, expect, it, vi } from 'vitest'
import { AppModule } from '@/app.module'
import { PrismaService } from '@/common/prisma/prisma.service'
import { configureApp } from '@/configure-app'

const database = process.env.TEST_DATABASE_URL

describe.skipIf(!database)('数据库连接恢复', () => {
  it('探针及时失败，连接恢复后可在慢握手下成功登录并初始化会话', async () => {
    const target = new URL(database!)
    if (!target.pathname.endsWith('_test')) throw new Error('连接恢复用例需要专用 *_test 数据库')
    let delay = Infinity
    let socketsCreated = 0
    const sockets = new Set<Socket>()
    const server = createServer((incoming) => {
      socketsCreated++
      sockets.add(incoming)
      incoming.on('error', () => incoming.destroy())
      let outgoing: Socket | undefined
      const timer = Number.isFinite(delay) ? setTimeout(() => {
        outgoing = createConnection({ host: target.hostname, port: Number(target.port || '5432') })
        outgoing.on('error', () => incoming.destroy())
        outgoing.on('close', () => incoming.destroy())
        incoming.pipe(outgoing).pipe(incoming)
      }, delay) : undefined
      incoming.on('close', () => {
        clearTimeout(timer)
        outgoing?.destroy()
        sockets.delete(incoming)
      })
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const proxy = new URL(target)
    proxy.hostname = '127.0.0.1'
    proxy.port = String((server.address() as AddressInfo).port)
    let app: INestApplication | undefined
    const seed = new PrismaService()
    const username = 'recovery-fixture-' + randomUUID()
    const password = 'recovery-fixture-password'
    try {
      await seed.maintenanceAccount.create({ data: { id: username, payload: {
        id: username, username, name: username, passwordHash: await bcrypt.hash(password, 4),
      } } })
      vi.stubEnv('NODE_ENV', 'development')
      vi.stubEnv('DATABASE_URL', proxy.toString())
      vi.stubEnv('DB_CONNECTION_TIMEOUT_MS', '5000')
      vi.stubEnv('DB_TRANSACTION_MAX_WAIT_MS', '6000')
      vi.stubEnv('MCP_WATCH_WORKER_INTERVAL_MS', '0')
      vi.stubEnv('APP_ORIGIN', 'http://localhost:5173')
      const testing = await Test.createTestingModule({ imports: [AppModule] }).compile()
      app = testing.createNestApplication()
      configureApp(app)
      await app.init()
      const http = request(app.getHttpServer())
      const login = () => http.post('/api/maintenance/login').set('Origin', 'http://localhost:5173')
        .send({ username, password })
      const readyStarted = performance.now()
      await Promise.all(Array.from({ length: 3 }, () => http.get('/api/ready').expect(503, { status: 'unavailable' })))
      expect(performance.now() - readyStarted).toBeLessThan(3900)
      expect(socketsCreated).toBe(1)
      await login().expect(503)
      delay = 2500
      const { body } = await login().expect(200)
      await http.get('/api/maintenance/bootstrap').set('Authorization', 'Bearer ' + body.token)
        .expect(200).expect(({ body: bootstrap }) => expect(bootstrap.me.username).toBe(username))
      await http.get('/api/ready').expect(200, { status: 'ready' })
    } finally {
      for (const socket of sockets) socket.destroy()
      try {
        await app?.close()
        await seed.maintenanceAccount.deleteMany({ where: { id: username } })
      } finally {
        await seed.$disconnect()
        server.close()
        vi.unstubAllEnvs()
      }
    }
  }, 25_000)
})
