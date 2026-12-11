import type { McpServer } from '@modelcontextprotocol/server'
import { stageDefinitions } from '@/modules/molds'
import type { McpPrincipal } from './mcp-oauth.service'

const resources = [
  { name: 'stage-dictionary', title: '标准工序字典', content: { stages: stageDefinitions } },
  { name: 'field-guide', title: '工序填报字段', content: {
    fields: { planDate: '计划日', startDate: '开始日', completeDate: '完成日', progress: '进度' },
    dates: '北京时间自然日 YYYY-MM-DD，null 清空，省略保留',
    progress: '0–100 整数', proposal: '30 分钟内由发起人登录平台审阅',
  } },
  { name: 'metric-policy', title: '新模统计口径', content: {
    day: '北京时间业务日', delay: '计划日早于业务日、无完成日且进度低于 100',
    achievement: '按计划所在月统计，达成率为按期完成数除以计划数。分母为零时返回 null。',
    scope: '月度、人员和逐月人员统计试模打样 S90，人员取模钳工。工序维度分别统计各标准工序。',
  } },
]

export function registerMoldResources(server: McpServer, principal: McpPrincipal) {
  if (!principal.scopes.has('molds:read')) return
  for (const { name, title, content } of resources) {
    server.registerResource(name, 'mold-platform://' + name, { title, mimeType: 'application/json' },
      async (uri) => ({
        contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify({ version: '1', ...content }) }],
      }))
  }
}
