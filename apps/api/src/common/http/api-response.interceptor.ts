import {
  Injectable, StreamableFile,
  type CallHandler, type ExecutionContext, type NestInterceptor,
} from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import type { Response } from 'express'
import { map } from 'rxjs'
import { skipResponseWrapKey } from './skip-response-wrap'

@Injectable()
export class ApiResponseInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    if (this.reflector.getAllAndOverride(skipResponseWrapKey, [context.getHandler(), context.getClass()])) {
      return next.handle()
    }
    return next.handle().pipe(map((data: unknown) => {
      if (data instanceof StreamableFile) return data
      context.switchToHttp().getResponse<Response>().status(200)
      if (isEnvelope(data)) return data
      return { code: 200, data: data ?? { ok: true }, msg: 'success', message: '操作成功' }
    }))
  }
}

function isEnvelope(value: unknown): boolean {
  return typeof value === 'object' && value !== null
    && ['code', 'data', 'msg', 'message'].every((key) => Object.hasOwn(value, key))
}
