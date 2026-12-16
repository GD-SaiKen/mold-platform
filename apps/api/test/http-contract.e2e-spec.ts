import 'reflect-metadata'
import { Body, Controller, type INestApplication, Post, Query, Get } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import { IsString } from 'class-validator'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AppModule } from '@/app.module'
import { configureApp } from '@/configure-app'
import { PaginationDto } from '@/common/http/pagination.dto'
import { SessionAccess } from '@/modules/auth/session.guard'
import { Prisma } from '@/generated/prisma/client'

class ContractDto {
  @IsString()
  label!: string
}

@Controller('contract-test')
@SessionAccess('public')
class ContractController {
  @Get('transaction-wait')
  transactionWait() {
    throw new Prisma.PrismaClientKnownRequestError('Transaction API error: Unable to start a transaction in the given time.', {
      code: 'P2028', clientVersion: 'test', meta: { error: 'Unable to start a transaction in the given time.' },
    })
  }

  @Get('transaction-expired')
  transactionExpired() {
    throw new Prisma.PrismaClientKnownRequestError('Transaction already closed: A query cannot be executed on an expired transaction.', {
      code: 'P2028', clientVersion: 'test',
    })
  }

  @Get()
  list(@Query() query: PaginationDto) {
    return { list: [], total: 0, page: query.page, pageSize: query.pageSize }
  }

  @Post()
  create(@Body() body: ContractDto) {
    return { id: 'sample', label: body.label }
  }
}

describe('HTTP contract', () => {
  let app: INestApplication

  beforeAll(async () => {
    const testing = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ContractController],
    }).compile()
    app = testing.createNestApplication()
    configureApp(app)
    await app.init()
  })

  afterAll(async () => app?.close())

  it('wraps default pagination once', async () => {
    const { body } = await request(app.getHttpServer()).get('/api/contract-test').expect(200)
    expect(body).toEqual({
      code: 200,
      data: { list: [], total: 0, page: 1, pageSize: 10 },
      msg: 'success',
      message: '操作成功',
    })
  })

  it('returns 400 for invalid pagination', async () => {
    const { body } = await request(app.getHttpServer()).get('/api/contract-test?pageSize=101').expect(400)
    expect(body).toMatchObject({ code: 400, data: null, msg: 'bad_request' })
  })

  it('returns 200 for creation', async () => {
    const { body } = await request(app.getHttpServer()).post('/api/contract-test')
      .set('Origin', 'http://localhost:5173').send({ label: '表单' }).expect(200)
    expect(body.data).toEqual({ id: 'sample', label: '表单' })
  })

  it('reports health separately from database readiness', async () => {
    await request(app.getHttpServer()).get('/api/health').expect(200, { status: 'ok' })
    const status = process.env.TEST_DATABASE_URL ? 200 : 503
    await request(app.getHttpServer()).get('/api/ready').expect(status)
  })

  it('returns a recoverable 503 when a transaction cannot obtain a connection', async () => {
    await request(app.getHttpServer()).get('/api/contract-test/transaction-wait').expect(503, {
      code: 503, data: null, msg: 'service_unavailable', message: '服务暂未就绪',
    })
  })

  it('keeps expired transactions distinct from connection failures', async () => {
    await request(app.getHttpServer()).get('/api/contract-test/transaction-expired').expect(500, {
      code: 500, data: null, msg: 'internal_error', message: '服务器繁忙，请稍后重试',
    })
  })
})
