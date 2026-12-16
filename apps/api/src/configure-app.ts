import type { NextFunction, Request, Response } from 'express'

import { randomUUID } from 'node:crypto'

import { RequestMethod, ValidationPipe, type INestApplication } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { ApiResponseInterceptor } from '@/common/http/api-response.interceptor'
import { HttpExceptionFilter } from '@/common/http/http-exception.filter'

export function configureApp(app: INestApplication) {
  app.use((_request: Request, response: Response, next: NextFunction) => {
    const requestId = randomUUID()
    response.locals.requestId = requestId
    response.locals.startedAt = performance.now()
    response.setHeader('X-Request-Id', requestId)
    next()
  })
  app.setGlobalPrefix('api', {
    exclude: [{ path: '.well-known/oauth-protected-resource/api/mcp', method: RequestMethod.GET }],
  })
  app.useGlobalPipes(new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }))
  app.useGlobalInterceptors(new ApiResponseInterceptor(app.get(Reflector)))
  app.useGlobalFilters(new HttpExceptionFilter())
}
