import { Module } from '@nestjs/common'
import { APP_GUARD } from '@nestjs/core'
import { AuditModule } from '@/modules/audit/audit.module'
import { AuthController } from './auth.controller'
import { AuthService } from './auth.service'
import { CredentialService } from './credential.service'
import { SessionGuard } from './session.guard'

@Module({
  imports: [AuditModule],
  controllers: [AuthController],
  providers: [AuthService, CredentialService, { provide: APP_GUARD, useClass: SessionGuard }],
  exports: [AuthService],
})
export class AuthModule {}
