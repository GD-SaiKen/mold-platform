import { Injectable } from '@nestjs/common'
import { PrismaService } from '@/common/prisma/prisma.service'
import type { Prisma } from '@/generated/prisma/client'
import type { BindMcpIdentityDto } from '../dto/bind-mcp-identity.dto'

@Injectable()
export class McpIdentityRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findUserId(issuer: string, subject: string) {
    const row = await this.prisma.mcpIdentity.findUnique({
      where: { issuer_subject: { issuer, subject } }, select: { userId: true },
    })
    return row?.userId
  }

  create(tx: Prisma.TransactionClient, input: BindMcpIdentityDto) {
    return tx.mcpIdentity.create({ data: input, select: { id: true, issuer: true, subject: true, userId: true } })
  }
}
