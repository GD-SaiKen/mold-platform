import { Catch, HttpException, Logger, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common'
import type { Request, Response } from 'express'
import { databaseError } from '@/common/prisma/database-error'
import { Prisma } from '@/generated/prisma/client'

const errors: Record<number, [string, string]> = {
  400: ['bad_request', '请求参数不正确'],
  401: ['unauthorized', '请先登录'],
  403: ['forbidden', '没有操作权限'],
  404: ['not_found', '资源不存在'],
  409: ['conflict', '数据冲突，请刷新后重试'],
  429: ['too_many_requests', '操作过于频繁，请稍后重试'],
  500: ['internal_error', '服务器繁忙，请稍后重试'],
  503: ['service_unavailable', '服务暂未就绪'],
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name)

  catch(error: unknown, host: ArgumentsHost) {
    const database = databaseError(error)
    const status = error instanceof HttpException ? error.getStatus() : database.unavailable ? 503 : databaseStatus(error)
    const [msg, fallback] = errors[status] ?? ['request_error', '请求失败']
    const message = error instanceof HttpException && status < 500
      ? exceptionMessage(error, fallback)
      : fallback
    const http = host.switchToHttp()
    const response = http.getResponse<Response>()
    const request = http.getRequest<Request>()
    if (status >= 500) {
      const { requestId, startedAt } = response.locals
      this.logger.error({
        status, requestId, method: request.method, route: request.route?.path ?? '(未匹配)',
        phase: database.phase, errorCode: database.code,
        elapsedMs: typeof startedAt === 'number' ? Math.round(performance.now() - startedAt) : undefined,
      })
    }
    if (response.headersSent) {
      if (!response.writableEnded) response.end()
      return
    }
    if (/^\/api\/mcp\/?$/i.test(request.path)) {
      const code = status === 400 ? -32700 : status === 500 ? -32603 : -32000
      const protocolMessage = status === 400 ? '请求正文不是有效的 JSON' : message
      return response.status(status).json({ jsonrpc: '2.0', id: null, error: { code, message: protocolMessage } })
    }
    return response.status(status).json({
      code: status, data: null, msg, message,
    })
  }
}

function databaseStatus(error: unknown): number {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return 500
  if (error.code === 'P2002' || error.code === 'P2034') return 409
  if (error.code === 'P2025') return 404
  if (error.code === 'P2003' || error.code === 'P2000') return 400
  return 500
}

function exceptionMessage(error: HttpException, fallback: string): string {
  const payload = error.getResponse()
  if (typeof payload === 'string') return payload
  if (!('message' in payload)) return fallback
  const { message } = payload
  if (Array.isArray(message)) return message.join('；')
  return typeof message === 'string' ? message : fallback
}
