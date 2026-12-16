import { createHash, randomBytes } from 'node:crypto'
import { BadRequestException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common'
import { PrismaService } from '@/common/prisma/prisma.service'
import type { Prisma, SessionAudience } from '@/generated/prisma/client'
import { AuditService } from '@/modules/audit/audit.service'
import { CredentialService } from './credential.service'
import { currentUserSelect, mapCurrentUser } from './current-user'
import type { ChangePasswordDto, LoginDto } from './dto/credentials.dto'
import type { CurrentUserVo } from './vo/current-user.vo'

export const sessionMaxAge = 8 * 60 * 60 * 1000
const dummyHash = '$2b$12$LIM.AZB.zq2MUoRavkQQZevkI0NNGbXDsEXtpJEzI7UUah6j3H9yK'

export function digestSession(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly credentials: CredentialService,
    private readonly audit: AuditService,
  ) {}

  async login(input: LoginDto) {
    const account = await this.prisma.user.findUnique({
      where: { username: input.username.trim() },
      select: { ...currentUserSelect, enabled: true, moldAccess: true, passwordHash: true, legacySalt: true,
        temporaryPassword: true, temporaryPasswordUsed: true },
    })
    const matches = await this.credentials.verify(input.password, account?.passwordHash ?? dummyHash, account?.legacySalt ?? null)
    if (!account?.enabled || !account.moldAccess || !matches || account.temporaryPasswordUsed) {
      throw new UnauthorizedException('用户名或密码错误')
    }

    const passwordHash = account.legacySalt ? await this.credentials.hash(input.password) : account.passwordHash
    const token = randomBytes(32).toString('hex')
    const user = await this.prisma.$transaction(async (tx) => {
      const result = await tx.user.updateMany({
        where: { id: account.id, enabled: true, moldAccess: true, passwordHash: account.passwordHash, temporaryPasswordUsed: false },
        data: { passwordHash, legacySalt: null, temporaryPasswordUsed: account.temporaryPassword },
      })
      if (!result.count) throw new UnauthorizedException('凭据已变更，请重新登录')
      await tx.session.deleteMany({ where: { userId: account.id, expiresAt: { lte: new Date() } } })
      await tx.session.create({
        data: { userId: account.id, audience: 'MOLD_COOKIE', digest: digestSession(token), expiresAt: new Date(Date.now() + sessionMaxAge) },
      })
      return tx.user.findUniqueOrThrow({ where: { id: account.id }, select: currentUserSelect })
    })
    return { token, user: mapCurrentUser(user) }
  }

  async session(audience: SessionAudience, digest: string, tx: Prisma.TransactionClient = this.prisma): Promise<CurrentUserVo> {
    const session = await tx.session.findFirst({
      where: { digest, audience, expiresAt: { gt: new Date() },
        user: { enabled: true, ...(audience === 'MOLD_COOKIE' ? { moldAccess: true } : {}) } },
      select: { user: { select: currentUserSelect } },
    })
    if (!session) throw new UnauthorizedException('登录已失效，请重新登录')
    return mapCurrentUser(session.user)
  }

  async logout(audience: SessionAudience, digest: string, tx: Prisma.TransactionClient = this.prisma) {
    await tx.session.deleteMany({ where: { digest, audience } })
    return { ok: true } as const
  }

  async changePassword(actor: CurrentUserVo, input: ChangePasswordDto, legacy = false) {
    const account = await this.prisma.user.findUniqueOrThrow({
      where: { id: actor.id }, select: { passwordHash: true, legacySalt: true },
    })
    if (!await this.credentials.verify(input.oldPassword, account.passwordHash, account.legacySalt)) {
      throw new BadRequestException('旧密码不正确')
    }
    if (input.oldPassword === input.newPassword) throw new BadRequestException('新密码不能与旧密码相同')
    if (input.newPassword === '123456') throw new BadRequestException('新密码不能是初始密码 123456')
    const passwordHash = legacy ? await this.credentials.hash(input.newPassword) : await this.credentials.hashNew(input.newPassword)
    await this.prisma.$transaction(async (tx) => {
      const result = await tx.user.updateMany({
        where: { id: actor.id, passwordHash: account.passwordHash },
        data: { passwordHash, legacySalt: null, mustChangePassword: false,
          temporaryPassword: false, temporaryPasswordUsed: false },
      })
      if (!result.count) throw new UnauthorizedException('凭据已变更，请重新登录')
      await tx.session.deleteMany({ where: { userId: actor.id } })
      await this.audit.append(tx, {
        entity: 'user', entityId: actor.id, action: 'changePassword',
        actorId: actor.id, actorName: actor.displayName, changes: {},
      })
    })
    return { ok: true } as const
  }

  async resetPassword(actor: CurrentUserVo, userId: string, password: string) {
    const passwordHash = await this.credentials.hashNew(password)
    await this.prisma.$transaction(async (tx) => {
      const result = await tx.user.updateMany({
        where: { id: userId, enabled: true },
        data: { passwordHash, legacySalt: null, mustChangePassword: true,
          temporaryPassword: true, temporaryPasswordUsed: false },
      })
      if (!result.count) throw new NotFoundException('账号不存在或已停用')
      await tx.session.deleteMany({ where: { userId } })
      await this.audit.append(tx, {
        entity: 'user', entityId: userId, action: 'resetPassword',
        actorId: actor.id, actorName: actor.displayName, changes: {},
      })
    })
    return { ok: true } as const
  }
}
