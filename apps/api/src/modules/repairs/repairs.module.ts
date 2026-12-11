import { Module } from '@nestjs/common'
import { AuditModule } from '@/modules/audit/audit.module'
import { UsersModule } from '@/modules/users/users.module'
import { RepairsRepository } from './persistence/repairs.repository'
import { RepairsController } from './repairs.controller'
import { RepairsService } from './repairs.service'
import { RepairReportsController } from './repair-reports.controller'
import { RepairReportsService } from './repair-reports.service'
import { RepairReportsRepository } from './persistence/repair-reports.repository'

@Module({
  imports: [AuditModule, UsersModule],
  controllers: [RepairReportsController, RepairsController],
  providers: [RepairsRepository, RepairsService, RepairReportsRepository, RepairReportsService],
})
export class RepairsModule {}
