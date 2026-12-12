import { All, Controller, Module, Req, Res } from '@nestjs/common'
import { ApiExcludeController } from '@nestjs/swagger'
import type { Request, Response } from 'express'
import { SkipResponseWrap } from '@/common/http/skip-response-wrap'
import { CredentialService } from '@/modules/auth/credential.service'
import { SessionAccess } from '@/modules/auth/session.guard'
import { MaintenanceRepository } from './maintenance.repository'
import { MaintenanceService } from './maintenance.service'

@ApiExcludeController()
@SessionAccess('public')
@Controller('maintenance')
class MaintenanceController {
  constructor(private readonly maintenance: MaintenanceService) {}

  // The 3100 browser expects unwrapped JSON and original file downloads.
  @All('{*resource}')
  @SkipResponseWrap()
  async handle(@Req() req: Request, @Res() res: Response) {
    if (!['GET', 'POST', 'PUT', 'DELETE'].includes(req.method)) {
      return res.status(405).set('Allow', 'GET, POST, PUT, DELETE').json({ error: '请求方法不受支持' })
    }
    if (req.body !== undefined && (req.body === null || Array.isArray(req.body) || typeof req.body !== 'object')) {
      return res.status(400).json({ error: '请求体须是 JSON 对象' })
    }
    const response = await this.maintenance.handle({
      url: req.originalUrl, method: req.method, headers: { authorization: req.get('authorization') }, body: req.body ?? {},
    })
    return res.status(response.status).set(response.headers).set('Cache-Control', 'no-store').send(response.body)
  }
}

@Module({
  controllers: [MaintenanceController],
  providers: [MaintenanceService, MaintenanceRepository, CredentialService],
})
export class MaintenanceModule {}
