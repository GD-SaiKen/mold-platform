import { Module } from '@nestjs/common'
import { AuditModule } from '@/modules/audit/audit.module'
import { UsersModule } from '@/modules/users/users.module'
import { MoldsController } from './molds.controller'
import { MoldsService } from './molds.service'
import { MoldsRepository } from './persistence/molds.repository'
import { MoldReportsController } from './mold-reports.controller'
import { MoldReportsService } from './mold-reports.service'
import { MoldReportsRepository } from './persistence/mold-reports.repository'

@Module({
  imports: [AuditModule, UsersModule],
  controllers: [MoldReportsController, MoldsController],
  providers: [MoldsService, MoldsRepository, MoldReportsService, MoldReportsRepository],
})
export class MoldsModule {}
