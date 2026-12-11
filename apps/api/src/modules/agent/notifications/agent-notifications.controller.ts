import { Controller, Get, Query } from '@nestjs/common'
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { PaginationDto } from '@/common/http/pagination.dto'
import { CurrentUser } from '@/modules/auth/current-user'
import type { CurrentUserVo } from '@/modules/auth/vo/current-user.vo'
import { AgentNotificationsService } from './agent-notifications.service'

@ApiCookieAuth()
@ApiTags('Agent 站内提醒')
@Controller('agent/notifications')
export class AgentNotificationsController {
  constructor(private readonly notifications: AgentNotificationsService) {}

  @Get()
  @ApiOperation({ summary: '查询本人站内提醒' })
  list(@CurrentUser() actor: CurrentUserVo, @Query() query: PaginationDto) {
    return this.notifications.list(actor.id, query)
  }
}
