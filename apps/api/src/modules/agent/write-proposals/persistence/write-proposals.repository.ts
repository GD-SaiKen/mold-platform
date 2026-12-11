import { Injectable } from '@nestjs/common'
import { PrismaService } from '@/common/prisma/prisma.service'
import type { Prisma } from '@/generated/prisma/client'

@Injectable()
export class WriteProposalsRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(data: Prisma.AgentWriteProposalUncheckedCreateInput) {
    return this.prisma.agentWriteProposal.create({ data })
  }

  find(id: string, ownerId: string, tx: Prisma.TransactionClient = this.prisma) {
    return tx.agentWriteProposal.findFirst({ where: { id, ownerId } })
  }

  async lock(tx: Prisma.TransactionClient, id: string, ownerId: string) {
    await tx.$queryRaw`SELECT id FROM agent_write_proposals WHERE id = ${id} AND owner_id = ${ownerId} FOR UPDATE`
    return this.find(id, ownerId, tx)
  }

  update(tx: Prisma.TransactionClient, id: string, data: Prisma.AgentWriteProposalUpdateInput) {
    return tx.agentWriteProposal.update({ where: { id }, data })
  }
}
