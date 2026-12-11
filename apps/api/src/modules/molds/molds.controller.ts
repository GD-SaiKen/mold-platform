import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common'
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger'
import { ApiWrappedResponse } from '@/common/http/api-wrapped-response'
import { DeletedVo, UpdatedVo } from '@/common/http/operation-result.vo'
import { CurrentUser } from '@/modules/auth/current-user'
import { CurrentUserVo } from '@/modules/auth/vo/current-user.vo'
import { CreateMoldDto, MoldQueryDto, PatchMoldDto, PatchStageDto, VersionDto } from './dto/molds.dto'
import { MoldsService } from './molds.service'
import { stageDefinitions } from './stage-definitions'
import { MoldBoardPageVo, MoldDetailVo, MoldListVo } from './vo/molds.vo'

@ApiTags('新模进度')
@ApiCookieAuth()
@Controller('molds')
export class MoldsController {
  constructor(private readonly molds: MoldsService) {}

  @Get()
  @ApiWrappedResponse(MoldListVo)
  list(@CurrentUser() actor: CurrentUserVo, @Query() input: MoldQueryDto) {
    return this.molds.list(actor, input)
  }

  @Post()
  @ApiWrappedResponse(MoldDetailVo)
  create(@CurrentUser() actor: CurrentUserVo, @Body() input: CreateMoldDto) {
    return this.molds.create(actor, input)
  }

  @Get('board')
  @ApiWrappedResponse(MoldBoardPageVo)
  board(@CurrentUser() actor: CurrentUserVo, @Query() input: MoldQueryDto) {
    return this.molds.board(actor, input)
  }

  @Get('stages')
  stages() {
    return stageDefinitions
  }

  @Get(':id')
  @ApiWrappedResponse(MoldDetailVo)
  get(@CurrentUser() actor: CurrentUserVo, @Param('id') id: string) {
    return this.molds.get(actor, id)
  }

  @Patch(':id')
  @ApiWrappedResponse(UpdatedVo)
  update(@CurrentUser() actor: CurrentUserVo, @Param('id') id: string, @Body() input: PatchMoldDto) {
    return this.molds.update(actor, id, input)
  }

  @Delete(':id')
  @ApiWrappedResponse(DeletedVo)
  remove(@CurrentUser() actor: CurrentUserVo, @Param('id') id: string, @Body() input: VersionDto) {
    return this.molds.remove(actor, id, input.version)
  }

  @Patch(':id/stages/:stageCode')
  @ApiWrappedResponse(UpdatedVo)
  updateStage(@CurrentUser() actor: CurrentUserVo, @Param('id') id: string,
    @Param('stageCode') stageCode: string, @Body() input: PatchStageDto) {
    return this.molds.updateStage(actor, id, stageCode, input)
  }
}
