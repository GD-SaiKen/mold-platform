import { All, Controller, ForbiddenException, Get, HttpException, Req, Res } from '@nestjs/common'
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger'
import type { Request, Response } from 'express'
import { SkipResponseWrap } from '@/common/http/skip-response-wrap'
import { SessionAccess } from '@/modules/auth/session.guard'
import { McpHttpService } from './mcp-http.service'
import { McpOAuthService, mcpMetadataPath } from './mcp-oauth.service'

@ApiTags('Agent MCP')
@Controller()
@SessionAccess('mcp')
@SkipResponseWrap()
export class McpController {
  constructor(private readonly oauth: McpOAuthService, private readonly http: McpHttpService) {}

  @Get(mcpMetadataPath.slice(1))
  metadata() {
    return this.oauth.metadata()
  }

  @All('mcp')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'MCP Streamable HTTP，响应遵循 JSON-RPC 协议' })
  async handle(@Req() request: Request, @Res() response: Response) {
    try {
      const origin = request.get('origin')
      if (origin && origin !== this.oauth.origin) throw new ForbiddenException('请求来源无效')
      const bearer = /^Bearer ([A-Za-z0-9._~+/-]+=*)$/i.exec(request.get('authorization') ?? '')?.[1]
      if (!bearer) return this.unauthorized(response, false)
      const principal = await this.oauth.authenticate(bearer)
      await this.http.handle(request, response, principal)
    } catch (error) {
      if (response.headersSent) throw error
      if (error instanceof HttpException) {
        if (error.getStatus() === 401) return this.unauthorized(response, true)
        return this.protocolError(response, error.getStatus(), error.message)
      }
      throw error
    }
  }

  private unauthorized(response: Response, invalid: boolean) {
    const metadata = this.oauth.metadataUrl
    const attributes = ['realm="mold-platform"']
    if (metadata) attributes.push('resource_metadata="' + metadata + '"')
    if (invalid) attributes.push('error="invalid_token"')
    response.setHeader('WWW-Authenticate', 'Bearer ' + attributes.join(', '))
    return this.protocolError(response, 401, '请先授权模具平台')
  }

  private protocolError(response: Response, status: number, message: string) {
    return response.status(status).json({ jsonrpc: '2.0', id: null, error: { code: -32000, message } })
  }
}
