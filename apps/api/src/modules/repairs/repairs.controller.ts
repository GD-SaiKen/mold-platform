import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common'
import { ApiCookieAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger'
import { ApiWrappedResponse } from '@/common/http/api-wrapped-response'
import { DeletedVo, UpdatedVo } from '@/common/http/operation-result.vo'
import { CurrentUser } from '@/modules/auth/current-user'
import { CurrentUserVo } from '@/modules/auth/vo/current-user.vo'
import { CreateRepairDto, CreateUnidentifiedRepairDto, PatchRepairDto, RepairQueryDto, RepairVersionDto } from './dto/repairs.dto'
import { RepairsService } from './repairs.service'

@ApiTags('旧模维修')
@ApiCookieAuth()
@Controller('repairs')
export class RepairsController {
  constructor(private readonly repairs: RepairsService) {}

  @Get()
  @ApiOkResponse({ description: '维修台账分页' })
  list(@CurrentUser() user: CurrentUserVo, @Query() query: RepairQueryDto) {
    return this.repairs.list(user, query)
  }

  @Post()
  @ApiOkResponse({ description: '新建维修单详情' })
  create(@CurrentUser() user: CurrentUserVo, @Body() input: CreateRepairDto) {
    return this.repairs.create(user, input)
  }

  @Post('unidentified')
  @ApiOkResponse({ description: '按原报修表单开单，未提供实际模号时以该单编号归档' })
  createUnidentified(@CurrentUser() user: CurrentUserVo, @Body() input: CreateUnidentifiedRepairDto) {
    return this.repairs.createUnidentified(user, input)
  }

  @Get(':id')
  @ApiOkResponse({ description: '维修单详情及变更记录' })
  get(@CurrentUser() user: CurrentUserVo, @Param('id') id: string) {
    return this.repairs.get(user, id)
  }

  @Patch(':id')
  @ApiWrappedResponse(UpdatedVo)
  update(@CurrentUser() user: CurrentUserVo, @Param('id') id: string, @Body() input: PatchRepairDto) {
    return this.repairs.update(user, id, input)
  }

  @Delete(':id')
  @ApiWrappedResponse(DeletedVo)
  remove(@CurrentUser() user: CurrentUserVo, @Param('id') id: string, @Body() input: RepairVersionDto) {
    return this.repairs.remove(user, id, input.version)
  }

  @Post(':id/claim')
  @ApiWrappedResponse(UpdatedVo)
  claim(@CurrentUser() user: CurrentUserVo, @Param('id') id: string, @Body() input: RepairVersionDto) {
    return this.repairs.claim(user, id, input.version)
  }

  @Post(':id/rework')
  @ApiOkResponse({ description: '关联返修单详情' })
  rework(@CurrentUser() user: CurrentUserVo, @Param('id') id: string, @Body() input: RepairVersionDto) {
    return this.repairs.rework(user, id, input.version)
  }
}
