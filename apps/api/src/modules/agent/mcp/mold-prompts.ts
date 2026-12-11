import type { GetPromptResult, McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { McpPrincipal } from './mcp-oauth.service'

function message(...lines: string[]): GetPromptResult {
  return { messages: [{ role: 'user', content: { type: 'text', text: lines.filter(Boolean).join('\n') } }] }
}

export function registerMoldPrompts(server: McpServer, principal: McpPrincipal) {
  if (principal.scopes.has('molds:read')) {
    server.registerPrompt('mold-query', {
      title: '查询模具', argsSchema: z.object({ keyword: z.string().max(100).optional() }),
    }, ({ keyword }) => message(
      '使用 search_molds 区分精确模号和关键词。单条模糊结果也请用户核对编码，再读 get_mold_detail。',
      keyword ? '用户提供的搜索内容：' + JSON.stringify(keyword) : '先询问模号、机种、品号或品名。',
      '摘要包含模号、机种、状态、完成与延期工序数、数据截止日和模具详情链接。',
    ))
    server.registerPrompt('mold-delay-analysis', {
      title: '分析延期', argsSchema: z.object({ moldCode: z.string().max(100).optional(), period: z.string().max(40).optional() }),
    }, (input) => message(
      '单模分析读取 get_mold_progress_summary，达成率分析读取 get_mold_achievement。按所用口径注明时间和范围。',
      '用户给定的范围：' + JSON.stringify(input),
      '按事实、待核实原因和建议呈现。每条建议引用工序、模号或统计区间。字段缺失时标出需要核实的内容。',
    ))
  }
  if (principal.scopes.has('molds:propose')) {
    server.registerPrompt('mold-stage-entry', {
      title: '准备工序填报', argsSchema: z.object({
        moldCode: z.string().max(100).optional(), stage: z.string().max(60).optional(), change: z.string().max(600).optional(),
      }),
    }, (input) => message(
      '先明确模具唯一编码或 ID、标准工序和具体字段新值。关键词候选请用户核对。日期用 YYYY-MM-DD，明确清空才传 null。',
      '用户提供的填报内容：' + JSON.stringify(input),
      '用 prepare_stage_update 生成草稿，交付模号、工序、前后值、有效期和平台链接。请发起人打开链接审阅并确认。',
      '用户回来后用 get_write_proposal 查询结果。只有状态为 applied 才报告已写入。',
    ))
  }
}
