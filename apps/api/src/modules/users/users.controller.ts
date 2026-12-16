import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common'
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger'
import { ApiWrappedResponse } from '@/common/http/api-wrapped-response'
import { OkVo } from '@/common/http/operation-result.vo'
import { PaginationDto } from '@/common/http/pagination.dto'
import { AuthService } from '@/modules/auth/auth.service'
import { CurrentUser, type SessionRequest } from '@/modules/auth/current-user'
import { SessionAccess } from '@/modules/auth/session.guard'
import { CurrentUserVo } from '@/modules/auth/vo/current-user.vo'
import { ResetPasswordDto } from './dto/reset-password.dto'
import { UsersService } from './users.service'
import { UserOptionVo, UserPermissionsPageVo } from './vo/user-directory.vo'

@ApiTags('账号')
@ApiCookieAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService, private readonly auth: AuthService) {}

  @Get('permissions')
  @SessionAccess('admin')
  @ApiWrappedResponse(UserPermissionsPageVo)
  permissions(@Query() query: PaginationDto) {
    return this.users.permissions(query)
  }

  @Get('options')
  @ApiWrappedResponse(UserOptionVo, true)
  options() {
    return this.users.options()
  }

  @Post(':id/reset-password')
  @SessionAccess('credentials')
  @ApiWrappedResponse(OkVo)
  reset(@CurrentUser() user: CurrentUserVo, @Param('id') id: string, @Body() input: ResetPasswordDto, @Req() request: SessionRequest) {
    return this.auth.resetPassword(user, id, input.temporaryPassword, { audience: 'MOLD_COOKIE', digest: request.sessionDigest })
  }
}
