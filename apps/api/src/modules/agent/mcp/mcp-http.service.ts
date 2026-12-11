import { Injectable } from '@nestjs/common'
import { McpServer, WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/server'
import type { Request as ExpressRequest, Response as ExpressResponse } from 'express'
import { McpOAuthService, type McpPrincipal } from './mcp-oauth.service'
import { MoldQueryTools } from './mold-query-tools'
import { registerMoldPrompts } from './mold-prompts'
import { registerMoldResources } from './mold-resources'
import { MoldWatchTools } from './mold-watch-tools'
import { WriteProposalTools } from './write-proposal-tools'

@Injectable()
export class McpHttpService {
  constructor(
    private readonly oauth: McpOAuthService,
    private readonly queryTools: MoldQueryTools,
    private readonly writeTools: WriteProposalTools,
    private readonly watchTools: MoldWatchTools,
  ) {}

  async handle(request: ExpressRequest, response: ExpressResponse, principal: McpPrincipal) {
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST')
      response.status(405).json({
        jsonrpc: '2.0', id: null, error: { code: -32000, message: 'MCP 入口仅接受 POST' },
      })
      return
    }
    const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true })
    const server = new McpServer({ name: 'mold-platform', version: '1.0.0' }, {
      capabilities: { tools: {}, prompts: {}, resources: {} },
    })
    this.queryTools.register(server, principal, this.oauth.origin!)
    this.writeTools.register(server, principal)
    this.watchTools.register(server, principal)
    registerMoldPrompts(server, principal)
    registerMoldResources(server, principal)
    const headers = new Headers()
    for (const header of ['accept', 'content-type', 'mcp-protocol-version', 'mcp-session-id']) {
      const value = request.get(header)
      if (value) headers.set(header, value)
    }
    await server.connect(transport)
    try {
      const protocolResponse = await transport.handleRequest(
        new Request('http://localhost/api/mcp', { method: request.method, headers }),
        { parsedBody: request.body },
      )
      protocolResponse.headers.forEach((value, name) => response.setHeader(name, value))
      const body = await protocolResponse.text()
      response.status(protocolResponse.status).end(body)
    } finally {
      await server.close()
    }
  }
}
