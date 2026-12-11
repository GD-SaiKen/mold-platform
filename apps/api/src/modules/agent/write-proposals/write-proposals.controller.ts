import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common'
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import { CurrentUser } from '@/modules/auth/current-user'
import type { CurrentUserVo } from '@/modules/auth/vo/current-user.vo'
import { ConfirmWriteProposalDto } from './dto/confirm-write-proposal.dto'
import { WriteProposalsService } from './write-proposals.service'

@ApiTags('Agent 工序草稿')
@ApiCookieAuth()
@Controller('agent/write-proposals')
export class WriteProposalsController {
  constructor(private readonly proposals: WriteProposalsService) {}

  @Get(':id')
  @ApiOperation({ summary: '查看本人草稿' })
  get(@CurrentUser() actor: CurrentUserVo, @Param('id', ParseUUIDPipe) id: string) {
    return this.proposals.get(actor, id)
  }

  @Post(':id/confirmations')
  @ApiOperation({ summary: '人工确认或拒绝本人草稿' })
  decide(@CurrentUser() actor: CurrentUserVo, @Param('id', ParseUUIDPipe) id: string, @Body() input: ConfirmWriteProposalDto) {
    return this.proposals.decide(actor, id, input.decision)
  }
}
