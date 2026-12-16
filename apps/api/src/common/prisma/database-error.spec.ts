import { describe, expect, it } from 'vitest'
import { Prisma } from '@/generated/prisma/client'

import { databaseError } from './database-error'

describe('databaseError', () => {
  it('识别嵌套的 pg 建连超时，不返回异常正文', () => {
    const cause = new Error('Connection terminated due to connection timeout')
    expect(databaseError(new Error('含敏感上下文的包装异常', { cause }))).toEqual({
      code: 'pg_connection', phase: 'connection', unavailable: true,
    })
  })

  it('识别 SQLSTATE 断连，同样保留执行阶段的约束错误', () => {
    const rawError = (code: string) => new Prisma.PrismaClientKnownRequestError('内部数据库错误', {
      code: 'P2010', clientVersion: 'test', meta: { code },
    })
    expect(databaseError(rawError('08006'))).toEqual({ code: '08006', phase: 'connection', unavailable: true })
    expect(databaseError(rawError('23505'))).toEqual({ code: 'P2010', phase: 'query', unavailable: false })
  })

  it('不把未知错误及循环 cause 误报为数据库不可用', () => {
    const error = new Error('timeout in application handler')
    error.cause = error
    expect(databaseError(error)).toEqual({ code: 'unknown', phase: 'unknown', unavailable: false })
  })
})
