import { Module } from '@nestjs/common'
import { CredentialService } from '@/modules/auth/credential.service'
import { MaintenanceQueryRepository } from '@/modules/maintenance/persistence/maintenance-query.repository'

import { MaintenanceController } from './maintenance.controller'
import { MaintenanceQueryService } from './maintenance-query.service'
import { MaintenanceRepository } from './maintenance.repository'
import { MaintenanceService } from './maintenance.service'

@Module({
  controllers: [MaintenanceController],
  providers: [MaintenanceService, MaintenanceRepository, MaintenanceQueryService, MaintenanceQueryRepository, CredentialService],
})
export class MaintenanceModule {}
