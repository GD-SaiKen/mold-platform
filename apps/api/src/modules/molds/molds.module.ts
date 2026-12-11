import { Module } from '@nestjs/common'
import { AuditModule } from '@/modules/audit/audit.module'
import { UsersModule } from '@/modules/users/users.module'
import { MoldsController } from './molds.controller'
import { MoldsService } from './molds.service'
import { MoldsRepository } from './persistence/molds.repository'

@Module({
  imports: [AuditModule, UsersModule],
  controllers: [MoldsController],
  providers: [MoldsService, MoldsRepository],
})
export class MoldsModule {}
