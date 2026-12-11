import { Module } from '@nestjs/common'
import { AuditModule } from '@/modules/audit/audit.module'
import { MoldsModule } from '@/modules/molds'
import { MoldQueryTools } from './mcp/mold-query-tools'
import { UsersModule } from '@/modules/users/users.module'
import { WriteProposalsController } from './write-proposals/write-proposals.controller'
import { WriteProposalsService } from './write-proposals/write-proposals.service'
import { WriteProposalsRepository } from './write-proposals/persistence/write-proposals.repository'
import { WriteProposalTools } from './mcp/write-proposal-tools'
import { MoldWatchTools } from './mcp/mold-watch-tools'
import { MoldWatchesService } from './watches/mold-watches.service'
import { MoldWatchesRepository } from './watches/persistence/mold-watches.repository'
import { MoldWatchWorkerService } from './watches/mold-watch-worker.service'
import { AgentNotificationsController } from './notifications/agent-notifications.controller'
import { AgentNotificationsService } from './notifications/agent-notifications.service'
import { McpController } from './mcp/mcp.controller'
import { McpHttpService } from './mcp/mcp-http.service'
import { McpIdentityController } from './mcp/mcp-identity.controller'
import { McpIdentityService } from './mcp/mcp-identity.service'
import { McpOAuthService } from './mcp/mcp-oauth.service'
import { McpIdentityRepository } from './mcp/persistence/mcp-identity.repository'

@Module({
  imports: [AuditModule, UsersModule, MoldsModule],
  controllers: [McpController, McpIdentityController, WriteProposalsController, AgentNotificationsController],
  providers: [
    McpHttpService, McpIdentityService, McpIdentityRepository, McpOAuthService, MoldQueryTools,
    WriteProposalTools, WriteProposalsService, WriteProposalsRepository,
    MoldWatchTools, MoldWatchesService, MoldWatchesRepository, MoldWatchWorkerService, AgentNotificationsService,
  ],
})
export class AgentModule {}
