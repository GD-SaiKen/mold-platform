import { HttpException, Logger } from '@nestjs/common'
import type { McpServer } from '@modelcontextprotocol/server'
import type { z } from 'zod'
import type { McpPrincipal, McpScope } from './mcp-oauth.service'

const logger = new Logger('McpTools')
const businessCodes: Record<number, string> = {
  400: 'bad_request', 401: 'unauthorized', 403: 'forbidden', 404: 'not_found', 409: 'conflict',
}

export function registerTool<Input, Output extends Record<string, unknown>>(
  server: McpServer, principal: McpPrincipal, scope: McpScope,
  name: string, description: string, inputSchema: z.ZodType<Input>, outputSchema: z.ZodType<Output>,
  run: (input: Input) => Promise<Output>, readOnlyHint = true,
) {
  server.registerTool(name, { description, inputSchema, outputSchema, annotations: { readOnlyHint } }, async (input) => {
    if (!principal.scopes.has(scope)) return failure('insufficient_scope', '此操作需要授权 ' + scope)
    try {
      const result = await run(input)
      return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result }
    } catch (error) {
      if (error instanceof HttpException) {
        const code = businessCodes[error.getStatus()]
        if (code) return failure(code, error.message)
      }
      logger.error('Tool ' + name + ' failed: ' + (error instanceof Error ? error.name : 'Unknown'))
      return failure('internal_error', '服务暂不可用，请重试')
    }
  })
}

function failure(code: string, message: string) {
  return { isError: true as const, content: [{ type: 'text' as const, text: JSON.stringify({ code, message }) }] }
}
