import {
  ForbiddenException, Injectable, SetMetadata, UnauthorizedException,
  type CanActivate, type ExecutionContext,
} from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { AuthService, digestSession } from './auth.service'
import type { SessionRequest } from './current-user'

export const sessionCookie = 'mold_session'
const sessionAccess = 'mold-platform:session-access'
type Access = 'public' | 'password-change' | 'admin' | 'credentials' | 'mcp'
export const SessionAccess = (access: Access) => SetMetadata(sessionAccess, access)

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly auth: AuthService, private readonly reflector: Reflector) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const access = this.reflector.getAllAndOverride<Access>(sessionAccess, [context.getHandler(), context.getClass()])
    if (access === 'mcp') return true
    const request = context.switchToHttp().getRequest<SessionRequest>()
    if (access === 'public' && request.method === 'GET') return true
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) this.checkOrigin(request)
    if (access === 'public') return true

    const entry = request.headers.cookie?.split(';').map((item) => item.trim())
      .find((item) => item.startsWith(sessionCookie + '='))
    const token = entry?.slice(sessionCookie.length + 1)
    if (!token || !/^[a-f\d]{64}$/.test(token)) throw new UnauthorizedException('请先登录')
    request.sessionDigest = digestSession(token)
    request.user = await this.auth.session('MOLD_COOKIE', request.sessionDigest)
    if (request.user.mustChangePassword && access !== 'password-change') throw new ForbiddenException('请先修改密码')
    if (access === 'admin' && !request.user.permissions.admin) throw new ForbiddenException('仅管理员可执行此操作')
    if (access === 'credentials' && !request.user.canManageCredentials) throw new ForbiddenException('无统一凭据管理权限')
    return true
  }

  private checkOrigin(request: SessionRequest) {
    const origin = request.get('origin')
    const configured = process.env.APP_ORIGIN
    const allowed = configured
      ? origin === configured
      : process.env.NODE_ENV !== 'production'
        && (origin === 'http://localhost:5173' || origin === 'http://127.0.0.1:5173')
    if (!allowed) throw new ForbiddenException('请求来源无效')
  }
}
