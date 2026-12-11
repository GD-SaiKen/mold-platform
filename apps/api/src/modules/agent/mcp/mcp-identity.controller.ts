import { Body, Controller, Post } from '@nestjs/common'
import { CurrentUser } from '@/modules/auth/current-user'
import { SessionAccess } from '@/modules/auth/session.guard'
import type { CurrentUserVo } from '@/modules/auth/vo/current-user.vo'
import { BindMcpIdentityDto } from './dto/bind-mcp-identity.dto'
import { McpIdentityService } from './mcp-identity.service'

@Controller('agent/mcp-identities')
@SessionAccess('admin')
export class McpIdentityController {
  constructor(private readonly identities: McpIdentityService) {}

  @Post()
  bind(@CurrentUser() actor: CurrentUserVo, @Body() input: BindMcpIdentityDto) {
    return this.identities.bind(actor, input)
  }
}
