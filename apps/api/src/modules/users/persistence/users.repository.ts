import { Injectable } from '@nestjs/common'
import { pagination, type PaginationDto } from '@/common/http/pagination.dto'
import { PrismaService } from '@/common/prisma/prisma.service'
import { currentUserSelect } from '@/modules/auth/current-user'

@Injectable()
export class UsersRepository {
  constructor(private readonly prisma: PrismaService) {}

  permissions(query: PaginationDto) {
    return this.prisma.$transaction([
      this.prisma.user.findMany({
        ...pagination(query),
        orderBy: { username: 'asc' },
        select: { ...currentUserSelect, roles: true },
      }),
      this.prisma.user.count(),
    ])
  }
}
