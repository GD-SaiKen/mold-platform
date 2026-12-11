import { Module } from '@nestjs/common'
import { AuditModule } from '@/modules/audit/audit.module'
import { UsersModule } from '@/modules/users/users.module'
import { RepairsRepository } from './persistence/repairs.repository'
import { RepairsController } from './repairs.controller'
import { RepairsService } from './repairs.service'

@Module({
  imports: [AuditModule, UsersModule],
  controllers: [RepairsController],
  providers: [RepairsRepository, RepairsService],
})
export class RepairsModule {}
