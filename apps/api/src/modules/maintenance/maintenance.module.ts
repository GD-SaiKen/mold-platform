import { Module } from '@nestjs/common'
import { AuditModule } from '@/modules/audit/audit.module'
import { AuthModule } from '@/modules/auth/auth.module'
import { MaintenanceIdentityRepository } from '@/modules/maintenance/persistence/maintenance-identity.repository'
import { MaintenanceQueryRepository } from '@/modules/maintenance/persistence/maintenance-query.repository'

import { MaintenanceController } from './maintenance.controller'
import { MaintenanceAccessService } from './maintenance-access.service'
import { MaintenanceAuthController } from './maintenance-auth.controller'
import { MaintenanceIdentityService } from './maintenance-identity.service'
import { MaintenanceQueryService } from './maintenance-query.service'
import { MaintenanceRepository } from './maintenance.repository'
import { MaintenanceV2Controller } from './maintenance-v2.controller'
import { MaintenanceService } from './maintenance.service'
import { MaintenanceCommandService } from './maintenance-command.service'
import { MaintenanceOrderRepository } from './persistence/maintenance-order.repository'
import { MaintenanceWorkService } from './maintenance-work.service'

@Module({
  imports: [AuthModule, AuditModule],
  controllers: [MaintenanceAuthController, MaintenanceV2Controller, MaintenanceController],
  providers: [MaintenanceWorkService, MaintenanceOrderRepository, MaintenanceCommandService, MaintenanceService, MaintenanceRepository, MaintenanceQueryService, MaintenanceQueryRepository,
    MaintenanceAccessService, MaintenanceIdentityService, MaintenanceIdentityRepository],
})
export class MaintenanceModule {}
