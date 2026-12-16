import { BadRequestException, Injectable } from '@nestjs/common'
import type { PaginationDto } from '@/common/http/pagination.dto'
import { PrismaService } from '@/common/prisma/prisma.service'
import { currentUserSelect, mapCurrentUser } from '@/modules/auth/current-user'
import type { Prisma } from '@/generated/prisma/client'
import { UsersRepository } from './persistence/users.repository'

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService, private readonly repository: UsersRepository) {}

  async permissions(query: PaginationDto) {
    const [accounts, total] = await this.repository.permissions(query)
    return {
      list: accounts.map((account) => ({ ...mapCurrentUser(account), roles: account.roles })),
      total, page: query.page, pageSize: query.pageSize,
    }
  }

  options() {
    return this.prisma.user.findMany({
      where: { enabled: true, moldAccess: true },
      orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
      select: { id: true, displayName: true, roles: true, repairTeam: true, legacyRole: true, legacyPosition: true },
    })
  }

  async getActiveActor(id: string, tx: Prisma.TransactionClient = this.prisma) {
    const user = await tx.user.findFirst({ where: { id, enabled: true, moldAccess: true }, select: currentUserSelect })
    return user ? mapCurrentUser(user) : null
  }

  async requireEnabled(tx: Prisma.TransactionClient, ids: string[]): Promise<void> {
    const distinct = Array.from(new Set(ids))
    if (!distinct.length) return
    const count = await tx.user.count({ where: { id: { in: distinct }, enabled: true, moldAccess: true } })
    if (count !== distinct.length) throw new BadRequestException('所选人员不存在或已停用')
  }
}
