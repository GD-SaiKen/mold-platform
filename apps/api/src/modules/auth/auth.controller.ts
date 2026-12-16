import { Body, Controller, Get, Post, Req, Res } from '@nestjs/common'
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger'
import type { CookieOptions, Response } from 'express'
import { ApiWrappedResponse } from '@/common/http/api-wrapped-response'
import { OkVo } from '@/common/http/operation-result.vo'
import { AuthService, sessionMaxAge } from './auth.service'
import { CurrentUser, type SessionRequest } from './current-user'
import { ChangePasswordDto, LegacyChangePasswordDto, LoginDto } from './dto/credentials.dto'
import { SessionAccess, sessionCookie } from './session.guard'
import { CurrentUserVo } from './vo/current-user.vo'

function cookieOptions(): CookieOptions {
  return { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/' }
}

@ApiTags('会话')
@ApiCookieAuth()
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('login')
  @SessionAccess('public')
  @ApiWrappedResponse(CurrentUserVo)
  async login(@Body() input: LoginDto, @Res({ passthrough: true }) response: Response) {
    const { token, user } = await this.auth.login(input)
    response.cookie(sessionCookie, token, { ...cookieOptions(), maxAge: sessionMaxAge })
    return user
  }

  @Get('me')
  @SessionAccess('password-change')
  @ApiWrappedResponse(CurrentUserVo)
  me(@CurrentUser() user: CurrentUserVo) {
    return user
  }

  @Post('logout')
  @SessionAccess('password-change')
  @ApiWrappedResponse(OkVo)
  async logout(@Req() request: SessionRequest, @Res({ passthrough: true }) response: Response) {
    const result = await this.auth.logout('MOLD_COOKIE', request.sessionDigest)
    response.clearCookie(sessionCookie, cookieOptions())
    return result
  }

  @Post('change-password')
  @SessionAccess('password-change')
  @ApiWrappedResponse(OkVo)
  async changePassword(@CurrentUser() user: CurrentUserVo, @Body() input: ChangePasswordDto, @Req() request: SessionRequest,
    @Res({ passthrough: true }) response: Response) {
    const result = await this.auth.changePassword(user, input, { audience: 'MOLD_COOKIE', digest: request.sessionDigest })
    response.clearCookie(sessionCookie, cookieOptions())
    return result
  }

  @Post('legacy-change-password')
  @SessionAccess('password-change')
  @ApiWrappedResponse(OkVo)
  async legacyChangePassword(@CurrentUser() user: CurrentUserVo, @Body() input: LegacyChangePasswordDto, @Req() request: SessionRequest,
    @Res({ passthrough: true }) response: Response) {
    const result = await this.auth.changePassword(user, input, { audience: 'MOLD_COOKIE', digest: request.sessionDigest }, true)
    response.clearCookie(sessionCookie, cookieOptions())
    return result
  }
}
