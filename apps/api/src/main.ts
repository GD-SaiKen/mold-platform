import 'reflect-metadata'
import { resolve } from 'node:path'
import { Logger } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger'
import { config } from 'dotenv'
import { AppModule } from './app.module'
import { configureApp } from './configure-app'

config({ path: [resolve('.env'), resolve('../../.env')], quiet: true })

async function bootstrap() {
  const app = await NestFactory.create(AppModule)
  configureApp(app)
  if (process.env.NODE_ENV !== 'production') {
    const swagger = new DocumentBuilder().setTitle('模具进度与维修平台').addCookieAuth('mold_session')
      .addCookieAuth('maintenance_session', { type: 'apiKey', in: 'cookie' }, 'maintenance_session').addBearerAuth().build()
    SwaggerModule.setup('api/docs', app, () => SwaggerModule.createDocument(app, swagger))
  }
  app.enableShutdownHooks()
  await app.listen(Number(process.env.API_PORT ?? 3001), process.env.API_HOST ?? '0.0.0.0')
  if (process.env.NODE_ENV !== 'production') {
    Logger.log('API 已监听，通过 GET /api/ready 检查数据库就绪状态', 'Bootstrap')
  }
}

void bootstrap()
