/**
 * @file 维护平台 Cookie 认证接口
 * @description 新浏览器认证使用标准信封，与旧 3100 Bearer 协议分开
 * @author Codex
 * @date 2026-12-16
 */
import type { CookieOptions, Request, Response } from 'express'
import { Body, Controller, Get, Post, Req, Res } from '@nestjs/common'
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger'
import { ApiWrappedResponse } from '@/common/http/api-wrapped-response'
import { OkVo } from '@/common/http/operation-result.vo'
import { sessionMaxAge } from '@/modules/auth/auth.service'
import { ChangePasswordDto, LoginDto } from '@/modules/auth/dto/credentials.dto'
import { SessionAccess } from '@/modules/auth/session.guard'
import { MaintenanceSessionUserVo } from '@/modules/maintenance/vo/maintenance-session-user.vo'
import { MaintenanceService, maintenanceCookie, maintenanceCookieDigest } from './maintenance.service'

const cookieOptions = (): CookieOptions => ({ httpOnly: true, secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax', path: '/api/maintenance' })

@ApiTags('维护平台会话')
@ApiCookieAuth(maintenanceCookie)
@SessionAccess('public') // 复用写请求来源校验，维护会话由本模块校验。
@Controller('maintenance/auth')
export class MaintenanceAuthController {
  constructor(private readonly maintenance: MaintenanceService) {}

  @Post('login')
  @ApiWrappedResponse(MaintenanceSessionUserVo)
  async login(@Body() input: LoginDto, @Res({ passthrough: true }) res: Response) {
    const { token, profile } = await this.maintenance.login(input)
    res.cookie(maintenanceCookie, token, { ...cookieOptions(), maxAge: sessionMaxAge })
    return profile
  }

  @Get('me')
  @ApiWrappedResponse(MaintenanceSessionUserVo)
  me(@Req() req: Request) {
    return this.maintenance.me(maintenanceCookieDigest(req.headers.cookie))
  }

  @Post('logout')
  @ApiWrappedResponse(OkVo)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const result = await this.maintenance.logout(maintenanceCookieDigest(req.headers.cookie))
    res.clearCookie(maintenanceCookie, cookieOptions())
    return result
  }

  @Post('change-password')
  @ApiWrappedResponse(OkVo)
  async changePassword(@Req() req: Request, @Body() input: ChangePasswordDto, @Res({ passthrough: true }) res: Response) {
    const result = await this.maintenance.changePassword(maintenanceCookieDigest(req.headers.cookie), input)
    res.clearCookie(maintenanceCookie, cookieOptions())
    return result
  }
}
