import { Injectable } from '@nestjs/common'
import type { Prisma } from '@/generated/prisma/client'

@Injectable()
export class AuditService {
  async append(tx: Prisma.TransactionClient, entry: Prisma.AuditLogUncheckedCreateInput): Promise<void> {
    await tx.auditLog.create({ data: entry })
  }
}
