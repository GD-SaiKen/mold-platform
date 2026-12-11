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

const moldNo = randomUUID()
let app: INestApplication
let prisma: PrismaService

beforeAll(async () => {
  const testing = await Test.createTestingModule({ imports: [AppModule] }).compile()
  app = testing.createNestApplication()
  configureApp(app)
  await app.init()
  prisma = app.get(PrismaService)
})

afterAll(async () => {
  if (prisma) {
    await prisma.repairOrder.deleteMany({ where: { moldNo } })
    await prisma.user.deleteMany({ where: { username: moldNo } })
  }
  await app?.close()
})

it('uses full-history first repair, weighted totals, and exact mold history links', async () => {
  const password = 'repair-report-credential'
  await prisma.user.create({ data: { username: moldNo, displayName: '统计测试', passwordHash: await bcrypt.hash(password, 4) } })
  await prisma.repairOrder.createMany({ data: [
    { no: moldNo + '-first', moldNo, openDate: new Date('2026-11-10'), result: 'NG', reqDate: new Date('2026-11-20'),
      confirmDate: new Date('2026-11-21') },
    { no: moldNo + '-second', moldNo, openDate: new Date('2026-12-07'), result: 'OK', reqDate: new Date('2026-12-12'),
      confirmDate: new Date('2026-12-11') },
    { no: moldNo + '-deleted', moldNo, openDate: new Date('2026-12-08'), result: 'OK', delFlag: 1 },
  ] })
  const agent = request.agent(app.getHttpServer())
  await agent.post('/api/auth/login').set('Origin', 'http://localhost:5173').send({ username: moldNo, password }).expect(200)
  const monthly = await agent.get('/api/repairs/summary').query({ granularity: 'month', from: '2026-11-01', to: '2026-12-31' }).expect(200)
  expect(monthly.body.data.totals.plan).toEqual({ numerator: 1, denominator: 2, rate: 0.5 })
  expect(monthly.body.data.buckets[0].firstPass).toEqual({ numerator: 0, denominator: 0, rate: null })
  const metrics = await agent.get('/api/repairs/stats').query({ from: '2026-12-01', to: '2026-12-31' }).expect(200)
  expect(metrics.body.data.metrics.orders).toBe(1)
  const group = await agent.get('/api/repair-molds').query({ q: moldNo }).expect(200)
  expect(group.body.data.list).toEqual([expect.objectContaining({ moldNo, count: 2, open: 0, ng: 1 })])
  const ledger = await agent.get('/api/repairs').query({ moldNo }).expect(200)
  expect(ledger.body.data.total).toBe(2)
  expect(ledger.body.data.list.some((row: { id: string }) => row.id === group.body.data.list[0].latestId)).toBe(true)
})
