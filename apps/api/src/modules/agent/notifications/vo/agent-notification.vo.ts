import type { AgentNotification } from '@/generated/prisma/client'
import { moldUrl } from '../../mcp/mold-target'

export function agentNotificationView(row: AgentNotification, origin: string) {
  return {
    id: row.id, watchId: row.watchId, moldId: row.moldId, moldCode: row.moldCode, stageCode: row.stageCode,
    stageName: row.stageName, occurredAt: row.occurredAt.toISOString(), createdAt: row.createdAt.toISOString(),
    moldUrl: moldUrl(origin, row.moldId),
    message: '模具 ' + row.moldCode + ' 的「' + row.stageName + '」已填写完成日期 ' + row.completeDate + '。',
  }
}
