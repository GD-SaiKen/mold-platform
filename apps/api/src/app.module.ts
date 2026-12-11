import { Module } from '@nestjs/common'
import { ProbeController } from '@/common/http/probe.controller'
import { PrismaModule } from '@/common/prisma/prisma.module'
import { AuthModule } from '@/modules/auth/auth.module'
import { UsersModule } from '@/modules/users/users.module'

@Module({ imports: [PrismaModule, AuthModule, UsersModule], controllers: [ProbeController] })
export class AppModule {}
