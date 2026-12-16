import { Module } from '@nestjs/common'
import { AuditModule } from '@/modules/audit/audit.module'
import { AuthModule } from '@/modules/auth/auth.module'
import { MaintenanceIdentityRepository } from '@/modules/maintenance/persistence/maintenance-identity.repository'
import { MaintenanceQueryRepository } from '@/modules/maintenance/persistence/maintenance-query.repository'

import { MaintenanceController } from './maintenance.controller'
import { MaintenanceAuthController } from './maintenance-auth.controller'
import { MaintenanceIdentityService } from './maintenance-identity.service'
import { MaintenanceQueryService } from './maintenance-query.service'
import { MaintenanceRepository } from './maintenance.repository'
import { MaintenanceService } from './maintenance.service'

@Module({
  imports: [AuthModule, AuditModule],
  controllers: [MaintenanceAuthController, MaintenanceController],
  providers: [MaintenanceService, MaintenanceRepository, MaintenanceQueryService, MaintenanceQueryRepository,
    MaintenanceIdentityService, MaintenanceIdentityRepository],
})
export class MaintenanceModule {}
