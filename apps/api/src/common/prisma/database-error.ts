/**
 * @file 数据库故障分类
 * @description 为 HTTP 与后台任务生成可公开的错误类型与阶段
 * @author Codex
 * @date 2026-12-16
 */
import { Prisma } from '@/generated/prisma/client'

const CONNECTION_CODES = new Set([
  'P1001', 'P1002', 'P1017', 'P2024',
  '08000', '08001', '08003', '08006', '57P01', '57P02', '57P03', '53300',
])
const TRANSACTION_START_TIMEOUT = 'Unable to start a transaction in the given time.'
const DRIVER_CONNECTION_ERRORS = new Set([
  'Connection terminated due to connection timeout',
  'timeout exceeded when trying to connect',
  'Connection terminated unexpectedly',
])

/** 对照 Prisma 和 pg 的已知错误，禁止误把执行阶段异常归成连接不可用。 */
export function databaseError(error: unknown) {
  const seen = new Set<Error>()
  let current = error
  while (current instanceof Error && !seen.has(current)) {
    seen.add(current)
    if (current instanceof Prisma.PrismaClientKnownRequestError) {
      const { code, meta } = current
      if (code === 'P2028' && (meta?.error === TRANSACTION_START_TIMEOUT
        || current.message.endsWith(TRANSACTION_START_TIMEOUT))) {
        return { code, phase: 'transaction_acquire', unavailable: true }
      }
      const serverCode = code === 'P2010' && typeof meta?.code === 'string' ? meta.code : code
      if (CONNECTION_CODES.has(serverCode)) return { code: serverCode, phase: 'connection', unavailable: true }
      return { code, phase: 'query', unavailable: false }
    }
    if (current instanceof Prisma.PrismaClientInitializationError && current.errorCode
      && CONNECTION_CODES.has(current.errorCode)) {
      return { code: current.errorCode, phase: 'connection', unavailable: true }
    }
    if (DRIVER_CONNECTION_ERRORS.has(current.message)) {
      return { code: 'pg_connection', phase: 'connection', unavailable: true }
    }
    current = current.cause
  }
  return { code: 'unknown', phase: 'unknown', unavailable: false }
}
