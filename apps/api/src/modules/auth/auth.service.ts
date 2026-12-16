import { createHash, randomBytes } from 'node:crypto'
import { BadRequestException, ForbiddenException, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common'
import { PrismaService } from '@/common/prisma/prisma.service'
import type { Prisma, SessionAudience } from '@/generated/prisma/client'
import { AccountCredentialRepository } from '@/modules/auth/persistence/account-credential.repository'
import { AuditService } from '@/modules/audit/audit.service'
import { CredentialService } from './credential.service'
import { currentUserSelect, mapCurrentUser } from './current-user'
import type { ChangePasswordDto, LoginDto } from './dto/credentials.dto'
import type { CurrentUserVo } from './vo/current-user.vo'

export const sessionMaxAge = 8 * 60 * 60 * 1000
const dummyHash = '$2b$12$LIM.AZB.zq2MUoRavkQQZevkI0NNGbXDsEXtpJEzI7UUah6j3H9yK'
export type SessionProof = { audience: SessionAudience; digest: string }

const credentialSelect = { ...currentUserSelect, enabled: true, moldAccess: true, passwordHash: true, legacySalt: true,
  temporaryPassword: true, temporaryPasswordUsed: true } as const satisfies Prisma.UserSelect

export function digestSession(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly credentials: CredentialService,
    private readonly audit: AuditService,
    private readonly accounts: AccountCredentialRepository,
  ) {}

  async login(input: LoginDto) {
    return this.authenticate('MOLD_COOKIE', { username: input.username.trim() }, input)
  }

  async issueSession(audience: SessionAudience, userId: string, input: LoginDto,
    checkAccess: (tx: Prisma.TransactionClient) => Promise<void>, tx?: Prisma.TransactionClient) {
    return this.authenticate(audience, { id: userId }, input, checkAccess, tx)
  }

  private async authenticate(audience: SessionAudience, where: Prisma.UserWhereUniqueInput, input: LoginDto,
    checkAccess?: (tx: Prisma.TransactionClient) => Promise<void>, transaction?: Prisma.TransactionClient) {
    const account = await (transaction ?? this.prisma).user.findUnique({ where, select: credentialSelect })
    const matches = await this.credentials.verify(input.password, account?.passwordHash ?? dummyHash, account?.legacySalt ?? null)
    if (!account?.enabled || account.username !== input.username.trim() || (audience === 'MOLD_COOKIE' && !account.moldAccess)
      || !matches || account.temporaryPasswordUsed) {
      throw new UnauthorizedException('用户名或密码错误')
    }

    const passwordHash = account.legacySalt ? await this.credentials.hash(input.password) : account.passwordHash
    const token = randomBytes(audience === 'MAINTENANCE_LEGACY_BEARER' ? 24 : 32).toString('hex')
    const user = await this.inTransaction(transaction, async (tx) => {
      await this.accounts.lockAccounts(tx, [account.id])
      const current = await tx.user.findUnique({ where: { id: account.id }, select: credentialSelect })
      if (!current?.enabled || current.username !== account.username || current.passwordHash !== account.passwordHash
        || current.legacySalt !== account.legacySalt || current.temporaryPassword !== account.temporaryPassword
        || current.temporaryPasswordUsed || (audience === 'MOLD_COOKIE' && !current.moldAccess)) {
        throw new UnauthorizedException('凭据已变更，请重新登录')
      }
      if (checkAccess) await checkAccess(tx)
      if (current.legacySalt || current.temporaryPassword) {
        await tx.user.update({ where: { id: account.id }, data: { passwordHash, legacySalt: null,
          temporaryPasswordUsed: current.temporaryPassword } })
      }
      await tx.session.deleteMany({ where: { userId: account.id, expiresAt: { lte: new Date() } } })
      await tx.session.create({
        data: { userId: account.id, audience, digest: digestSession(token), expiresAt: new Date(Date.now() + sessionMaxAge) },
      })
      return current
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

  async changePassword(actor: CurrentUserVo, input: ChangePasswordDto, proof: SessionProof,
    legacy = false, transaction?: Prisma.TransactionClient) {
    const account = await (transaction ?? this.prisma).user.findUniqueOrThrow({
      where: { id: actor.id }, select: { passwordHash: true, legacySalt: true },
    })
    if (!await this.credentials.verify(input.oldPassword, account.passwordHash, account.legacySalt)) {
      throw new BadRequestException('旧密码不正确')
    }
    if (input.oldPassword === input.newPassword) throw new BadRequestException('新密码不能与旧密码相同')
    if (input.newPassword === '123456') throw new BadRequestException('新密码不能是初始密码 123456')
    const passwordHash = legacy ? await this.credentials.hash(input.newPassword) : await this.credentials.hashNew(input.newPassword)
    await this.inTransaction(transaction, async (tx) => {
      await this.accounts.lockAccounts(tx, [actor.id])
      const active = await this.session(proof.audience, proof.digest, tx)
      if (active.id !== actor.id) throw new UnauthorizedException('登录已失效，请重新登录')
      const result = await tx.user.updateMany({
        where: { id: actor.id, enabled: true, passwordHash: account.passwordHash, legacySalt: account.legacySalt },
        data: { passwordHash, legacySalt: null, mustChangePassword: false,
          temporaryPassword: false, temporaryPasswordUsed: false },
      })
      if (!result.count) throw new UnauthorizedException('凭据已变更，请重新登录')
      await this.revokeAccountSessions(tx, actor.id)
      await this.audit.append(tx, {
        entity: 'user', entityId: actor.id, action: 'changePassword',
        actorId: actor.id, actorName: actor.displayName, changes: {},
      })
    })
    return { ok: true } as const
  }

  async resetPassword(actor: CurrentUserVo, userId: string, password: string, proof: SessionProof) {
    if (password === '123456') throw new BadRequestException('临时密码不能使用初始密码')
    const passwordHash = await this.credentials.hashNew(password)
    await this.prisma.$transaction(async (tx) => {
      await this.accounts.lockAccounts(tx, [actor.id, userId])
      const active = await this.session('MOLD_COOKIE', proof.digest, tx)
      if (active.id !== actor.id || proof.audience !== 'MOLD_COOKIE') throw new UnauthorizedException('登录已失效，请重新登录')
      await this.requireCredentialOperator(tx, actor.id)
      const result = await tx.user.updateMany({
        where: { id: userId, enabled: true },
        data: { passwordHash, legacySalt: null, mustChangePassword: true,
          temporaryPassword: true, temporaryPasswordUsed: false },
      })
      if (!result.count) throw new NotFoundException('账号不存在或已停用')
      await this.revokeAccountSessions(tx, userId)
      await this.audit.append(tx, {
        entity: 'user', entityId: userId, action: 'resetPassword',
        actorId: actor.id, actorName: actor.displayName, changes: {},
      })
    })
    return { ok: true } as const
  }

  async requireCredentialOperator(tx: Prisma.TransactionClient, id: string) {
    const operator = await tx.user.findFirst({ where: { id, enabled: true, moldAccess: true,
      mustChangePassword: false, canManageCredentials: true }, select: { id: true, displayName: true } })
    if (!operator) throw new ForbiddenException('无统一凭据管理权限')
    return operator
  }

  async setAccountEnabled(actorId: string, userId: string, enabled: boolean): Promise<{ ok: true }> {
    return this.prisma.$transaction(async (tx) => {
      await this.accounts.lockAccounts(tx, [actorId, userId])
      const operator = await this.requireCredentialOperator(tx, actorId)
      const { count } = await tx.user.updateMany({ where: { id: userId }, data: { enabled } })
      if (!count) throw new NotFoundException('账号不存在')
      if (!enabled) await this.revokeAccountSessions(tx, userId)
      await this.audit.append(tx, { entity: 'user', entityId: userId, action: 'setAccountEnabled',
        actorId, actorName: operator.displayName, changes: { enabled } })
      return { ok: true }
    })
  }

  async revokeAccountSessions(tx: Prisma.TransactionClient, userId: string): Promise<void> {
    await this.accounts.revokeSessions(tx, userId)
  }

  async revokeMaintenanceSessions(tx: Prisma.TransactionClient, userId: string): Promise<void> {
    await tx.session.deleteMany({ where: { userId, audience: { in: ['MAINTENANCE_COOKIE', 'MAINTENANCE_LEGACY_BEARER'] } } })
  }

  /** 由维护批次在取得两把导入锁后调用，不在这里获取业务锁。 */
  lockAccountChanges(tx: Prisma.TransactionClient, ids: string[]) {
    return this.accounts.lockAccounts(tx, ids)
  }

  createMaintenanceAccount(tx: Prisma.TransactionClient, data: { username: string; displayName: string; passwordHash: string }) {
    return tx.user.create({ data: { ...data, moldAccess: false, temporaryPassword: true, mustChangePassword: true }, select: { id: true } })
  }

  /** 仅供核验清单，不读取凭据或会话。 */
  identityCandidates(tx: Prisma.TransactionClient, usernames: string[], names: string[], employeeNos: string[]) {
    return tx.user.findMany({ where: { OR: [
      { username: { in: usernames, mode: 'insensitive' } }, { displayName: { in: names } },
      { employeeNo: { in: employeeNos, mode: 'insensitive' } },
    ] }, orderBy: { id: 'asc' }, select: {
      ...currentUserSelect, employeeNo: true, enabled: true, moldAccess: true,
    } })
  }

  private inTransaction<T>(tx: Prisma.TransactionClient | undefined, work: (tx: Prisma.TransactionClient) => Promise<T>) {
    return tx ? work(tx) : this.prisma.$transaction(work)
  }
}
