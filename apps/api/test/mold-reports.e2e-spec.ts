import 'reflect-metadata'
import { randomUUID } from 'node:crypto'
import type { INestApplication } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import ExcelJS from 'exceljs'
import bcrypt from 'bcryptjs'
import request from 'supertest'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { AppModule } from '@/app.module'
import { PrismaService } from '@/common/prisma/prisma.service'
import { configureApp } from '@/configure-app'
import { MoldReportsService } from '@/modules/molds/mold-reports.service'

const key = randomUUID()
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
  await prisma?.mold.deleteMany({ where: { code: key } })
  await prisma?.user.deleteMany({ where: { username: key } })
  await app?.close()
})

it('exports current plan filters as CSV and includes both ends of the weekly window', async () => {
  const password = 'report-credential'
  await prisma.user.create({ data: { username: key, displayName: '报表', passwordHash: await bcrypt.hash(password, 4) } })
  await prisma.mold.create({ data: { code: key, species: '报表样本', stages: { create: [
    { code: 'S90', name: '试模打样', role: '模钳工', position: 20, progress: 100,
      planDate: new Date('2026-11-30'), completeDate: new Date('2026-12-03') },
    { code: 'S95', name: '交付/结案', role: '模钳工', position: 21, progress: 100,
      planDate: new Date('2026-12-10'), completeDate: new Date('2026-12-10') },
  ] } } })
  const agent = request.agent(app.getHttpServer())
  await agent.post('/api/auth/login').set('Origin', 'http://localhost:5173').send({ username: key, password }).expect(200)
  const filter = { year: 2026, month: 11 }
  const json = await agent.get('/api/molds/achievement').query(filter).expect(200)
  expect(json.body.data.month).toEqual([expect.objectContaining({ month: '2026-11', planned: 1, late: 1 })])
  const csv = await agent.get('/api/molds/achievement/export').query({ ...filter, dimension: 'month' }).expect(200)
  expect(csv.headers['content-type']).toContain('text/csv')
  expect(csv.text).toContain('"2026-11","","","1","0","1"')
  expect(csv.text).not.toContain('2026-12')
  await agent.get('/api/molds/weekly-report').expect(200).expect('Content-Type', /spreadsheetml/)
  const workbook = new ExcelJS.Workbook()
  const buffer = await app.get(MoldReportsService).weekly('2026-12-10')
  await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0])
  expect(workbook.worksheets.map((sheet) => sheet.name)).toEqual(['总览', '上周动态', '延期明细', '分组达成率'])
  const dates: unknown[] = []
  workbook.getWorksheet('上周动态')?.eachRow((row) => dates.push(row.getCell(8).value))
  expect(dates).toEqual(expect.arrayContaining(['2026-12-03', '2026-12-10']))
})
