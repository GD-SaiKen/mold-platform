import { Injectable } from '@nestjs/common'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { WriteProposalsService } from '../write-proposals/write-proposals.service'
import { stageChanges, writeProposalView } from '../write-proposals/vo/write-proposal.vo'
import type { McpPrincipal } from './mcp-oauth.service'
import { registerTool } from './mcp-tool'
import { moldTarget, stageInput } from './mold-target'

@Injectable()
export class WriteProposalTools {
  constructor(private readonly proposals: WriteProposalsService) {}

  register(server: McpServer, principal: McpPrincipal) {
    registerTool(server, principal, 'molds:propose', 'prepare_stage_update',
      '按用户已确认的精确模号和标准工序生成草稿，返回供本人审阅的链接',
      z.strictObject({ target: moldTarget, stageCode: stageInput, changes: stageChanges }), writeProposalView,
      (input) => this.proposals.prepare(principal.actor, input), false)
    registerTool(server, principal, 'molds:read', 'get_write_proposal', '查看本人草稿及人工确认结果',
      z.strictObject({ id: z.uuid() }), writeProposalView, ({ id }) => this.proposals.get(principal.actor, id))
  }
}
