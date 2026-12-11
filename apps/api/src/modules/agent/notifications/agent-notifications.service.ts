import { Injectable } from '@nestjs/common'
import { pagination, type PaginationDto } from '@/common/http/pagination.dto'
import { PrismaService } from '@/common/prisma/prisma.service'
import type { AgentMoldWatch, Prisma } from '@/generated/prisma/client'
import type { StageCompletionEvent } from '@/modules/molds'
import { McpOAuthService } from '../mcp/mcp-oauth.service'
import { agentNotificationView } from './vo/agent-notification.vo'

@Injectable()
export class AgentNotificationsService {
  constructor(private readonly prisma: PrismaService, private readonly oauth: McpOAuthService) {}

  async list(userId: string, query: PaginationDto) {
    const where = { userId, watch: { mold: { delFlag: 0 } } }
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.agentNotification.findMany({ where, ...pagination(query), orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
      this.prisma.agentNotification.count({ where }),
    ], { isolationLevel: 'RepeatableRead' })
    return {
      list: rows.map((row) => agentNotificationView(row, this.oauth.origin ?? '')),
      total, page: query.page, pageSize: query.pageSize,
    }
  }

  async record(tx: Prisma.TransactionClient, watch: AgentMoldWatch, event: StageCompletionEvent) {
    await tx.agentNotification.create({
      data: {
        watchId: watch.id, userId: watch.userId, moldId: watch.moldId, moldCode: watch.moldCode, stageCode: watch.stageCode,
        stageName: watch.stageName, occurredAt: event.occurredAt, completeDate: event.completeDate,
      },
    })
  }
}
