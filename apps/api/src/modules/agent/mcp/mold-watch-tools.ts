import { Injectable } from '@nestjs/common'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { MoldWatchesService, watchStatuses } from '../watches/mold-watches.service'
import type { McpPrincipal } from './mcp-oauth.service'
import { registerTool } from './mcp-tool'
import { moldTarget, pageInput, stageInput } from './mold-target'

const watchOutput = z.object({
  id: z.string().optional(), status: z.enum([...watchStatuses, 'already_completed']), moldId: z.string(),
  moldCode: z.string(), stageCode: z.string(), stageName: z.string(), moldUrl: z.string(),
  expiresAt: z.string().optional(), createdAt: z.string().optional(), matchedAt: z.string().nullable().optional(),
  completeDate: z.string().optional(), asOf: z.string().optional(),
})

@Injectable()
export class MoldWatchTools {
  constructor(private readonly watches: MoldWatchesService) {}

  register(server: McpServer, principal: McpPrincipal) {
    const { actor } = principal
    registerTool(server, principal, 'molds:watch', 'create_mold_watch', '订阅一道工序填写完成日期的事件',
      z.strictObject({ target: moldTarget, stageCode: stageInput, days: z.number().int().min(1).max(30).default(7) }),
      watchOutput, ({ target, stageCode, days }) => this.watches.create(actor, target, stageCode, days), false)
    registerTool(server, principal, 'molds:read', 'list_mold_watches', '查看本人订阅与命中状态',
      pageInput.strict().extend({ status: z.enum(watchStatuses).optional() }),
      z.object({ list: z.array(watchOutput), total: z.number(), page: z.number(), pageSize: z.number() }),
      ({ page, pageSize, status }) => this.watches.list(actor, { page, pageSize }, status))
    registerTool(server, principal, 'molds:watch', 'cancel_mold_watch', '取消本人的待命中订阅',
      z.strictObject({ id: z.uuid() }), watchOutput, ({ id }) => this.watches.cancel(actor, id), false)
  }
}
