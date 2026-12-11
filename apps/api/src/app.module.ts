import { Module } from '@nestjs/common'
import { ProbeController } from '@/common/http/probe.controller'
import { PrismaModule } from '@/common/prisma/prisma.module'

@Module({ imports: [PrismaModule], controllers: [ProbeController] })
export class AppModule {}
