import { Module } from '@nestjs/common'
import { APP_GUARD } from '@nestjs/core'
import { AuditModule } from '@/modules/audit/audit.module'
import { AccountCredentialRepository } from '@/modules/auth/persistence/account-credential.repository'
import { AuthController } from './auth.controller'
import { AuthService } from './auth.service'
import { CredentialService } from './credential.service'
import { SessionGuard } from './session.guard'

@Module({
  imports: [AuditModule],
  controllers: [AuthController],
  providers: [AuthService, CredentialService, AccountCredentialRepository, { provide: APP_GUARD, useClass: SessionGuard }],
  exports: [AuthService, CredentialService],
})
export class AuthModule {}
