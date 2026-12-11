import { BadRequestException, Injectable } from '@nestjs/common'
import { PrismaService } from '@/common/prisma/prisma.service'
import { AuditService } from '@/modules/audit/audit.service'
import type { CurrentUserVo } from '@/modules/auth/vo/current-user.vo'
import { UsersService } from '@/modules/users/users.service'
import type { BindMcpIdentityDto } from './dto/bind-mcp-identity.dto'
import { McpOAuthService } from './mcp-oauth.service'
import { McpIdentityRepository } from './persistence/mcp-identity.repository'

@Injectable()
export class McpIdentityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly users: UsersService,
    private readonly repository: McpIdentityRepository,
    private readonly oauth: McpOAuthService,
  ) {}

  async bind(actor: CurrentUserVo, input: BindMcpIdentityDto) {
    if (input.issuer !== this.oauth.issuer || input.subject !== input.subject.trim() || !input.subject.trim()) {
      throw new BadRequestException('签发方或主体标识无效')
    }
    return this.prisma.$transaction(async (tx) => {
      await this.users.requireEnabled(tx, [input.userId])
      const identity = await this.repository.create(tx, input)
      await this.audit.append(tx, {
        entity: 'mcpIdentity', entityId: identity.id, action: 'create',
        actorId: actor.id, actorName: actor.displayName,
        changes: { issuer: input.issuer, subject: input.subject, userId: input.userId },
      })
      return identity
    })
  }
}
