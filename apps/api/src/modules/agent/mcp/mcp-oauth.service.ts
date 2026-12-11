import { ForbiddenException, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common'
import type { CurrentUserVo } from '@/modules/auth/vo/current-user.vo'
import { UsersService } from '@/modules/users/users.service'
import { McpIdentityRepository } from './persistence/mcp-identity.repository'

export const mcpResourcePath = '/api/mcp'
export const mcpMetadataPath = '/.well-known/oauth-protected-resource/api/mcp'
export const mcpScopes = ['molds:read', 'molds:propose', 'molds:watch'] as const
export type McpScope = typeof mcpScopes[number]

export interface McpPrincipal {
  actor: CurrentUserVo
  scopes: ReadonlySet<McpScope>
}

function httpsUrl(value?: string): URL | undefined {
  if (!value) return
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' && !url.username && !url.password && !url.hash) return url
  } catch {
    return
  }
}

@Injectable()
export class McpOAuthService {
  constructor(private readonly identities: McpIdentityRepository, private readonly users: UsersService) {}

  get issuer() {
    const issuer = process.env.MCP_OAUTH_ISSUER
    return httpsUrl(issuer) ? issuer : undefined
  }

  get origin() {
    const origin = httpsUrl(process.env.MCP_PUBLIC_ORIGIN)
    return origin?.pathname === '/' && !origin.search ? origin.origin : undefined
  }

  get metadataUrl() {
    return this.origin ? this.origin + mcpMetadataPath : undefined
  }

  metadata() {
    const { issuer, origin } = this
    if (!issuer || !origin) throw new ServiceUnavailableException('MCP 尚未配置')
    return {
      resource: origin + mcpResourcePath,
      authorization_servers: [issuer],
      bearer_methods_supported: ['header'],
      scopes_supported: mcpScopes,
    }
  }

  async authenticate(bearer: string): Promise<McpPrincipal> {
    const { issuer, origin } = this
    const endpoint = httpsUrl(process.env.MCP_OAUTH_INTROSPECTION_URL)
    const client = process.env.MCP_OAUTH_INTROSPECTION_CLIENT_ID
    const secret = process.env.MCP_OAUTH_INTROSPECTION_CLIENT_SECRET
    if (!issuer || !origin || !endpoint || !client || !secret) {
      throw new ServiceUnavailableException('MCP 授权尚未配置')
    }

    let claims: Record<string, unknown>
    try {
      const basic = Buffer.from(encodeURIComponent(client) + ':' + encodeURIComponent(secret)).toString('base64')
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { Authorization: 'Basic ' + basic, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: bearer, token_type_hint: 'access_token' }),
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      })
      if (!response.ok) throw new Error('Introspection request failed')
      const body: unknown = await response.json()
      if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new Error('Invalid introspection response')
      claims = body as Record<string, unknown>
    } catch {
      throw new ServiceUnavailableException('授权服务暂不可用，请重试')
    }

    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud]
    if (claims.active !== true || claims.iss !== issuer || !audiences.includes(origin + mcpResourcePath)
      || typeof claims.exp !== 'number' || !Number.isFinite(claims.exp) || claims.exp <= Date.now() / 1000
      || typeof claims.sub !== 'string' || !claims.sub || claims.sub.length > 255) {
      throw new UnauthorizedException('授权无效或已过期')
    }

    const userId = await this.identities.findUserId(issuer, claims.sub)
    const actor = userId ? await this.users.getActiveActor(userId) : null
    if (!actor) throw new UnauthorizedException('账号未绑定或已停用')
    if (actor.mustChangePassword) throw new ForbiddenException('请先在平台修改密码')

    const granted = typeof claims.scope === 'string' ? claims.scope.split(/\s+/) : []
    return { actor, scopes: new Set(mcpScopes.filter((scope) => granted.includes(scope))) }
  }
}
