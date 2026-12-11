import { ValidationPipe, type INestApplication } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { ApiResponseInterceptor } from '@/common/http/api-response.interceptor'
import { HttpExceptionFilter } from '@/common/http/http-exception.filter'

export function configureApp(app: INestApplication) {
  app.setGlobalPrefix('api')
  app.useGlobalPipes(new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }))
  app.useGlobalInterceptors(new ApiResponseInterceptor(app.get(Reflector)))
  app.useGlobalFilters(new HttpExceptionFilter())
}
