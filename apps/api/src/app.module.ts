import { Module } from '@nestjs/common'
import { ProbeController } from '@/common/http/probe.controller'
import { PrismaModule } from '@/common/prisma/prisma.module'
import { AuthModule } from '@/modules/auth/auth.module'
import { MoldsModule } from '@/modules/molds/molds.module'
import { UsersModule } from '@/modules/users/users.module'
import { AgentModule } from '@/modules/agent/agent.module'
import { RepairsModule } from '@/modules/repairs/repairs.module'

import { MaintenanceModule } from '@/modules/maintenance/maintenance.module'

@Module({ imports: [PrismaModule, AuthModule, UsersModule, MoldsModule, RepairsModule, MaintenanceModule, AgentModule], controllers: [ProbeController] })
export class AppModule {}
