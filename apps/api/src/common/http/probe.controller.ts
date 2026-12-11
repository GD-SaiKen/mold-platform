import { Controller, Get, Res } from '@nestjs/common'
import { ApiOkResponse, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger'
import type { Response } from 'express'
import { PrismaService } from '@/common/prisma/prisma.service'
import { SessionAccess } from '@/modules/auth/session.guard'
import { SkipResponseWrap } from './skip-response-wrap'

@ApiTags('系统探针')
@SkipResponseWrap()
@SessionAccess('public')
@Controller()
export class ProbeController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('health')
  @ApiOkResponse({ schema: { example: { status: 'ok' } } })
  health() {
    return { status: 'ok' }
  }

  @Get('ready')
  @ApiOkResponse({ schema: { example: { status: 'ready' } } })
  @ApiServiceUnavailableResponse({ schema: { example: { status: 'unavailable' } } })
  async ready(@Res({ passthrough: true }) response: Response) {
    if (await this.prisma.isReady()) return { status: 'ready' }
    response.status(503)
    return { status: 'unavailable' }
  }
}
