/**
 * @file 维护账号核验与认证
 * @description 仅应用明确审批的人员关联；维护授权来自维护人员记录
 * @author Codex
 * @date 2026-12-16
 */
import { createHash } from 'node:crypto'
import { BadRequestException, ConflictException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common'
import { z } from 'zod'
import type { Prisma, SessionAudience } from '@/generated/prisma/client'
import { AuditService } from '@/modules/audit/audit.service'
import { AuthService } from '@/modules/auth/auth.service'
import { CredentialService } from '@/modules/auth/credential.service'
import type { LoginDto } from '@/modules/auth/dto/credentials.dto'
import type { CurrentUserVo } from '@/modules/auth/vo/current-user.vo'
import { MaintenanceIdentityRepository } from '@/modules/maintenance/persistence/maintenance-identity.repository'
import type { MaintenanceSessionUserVo } from '@/modules/maintenance/vo/maintenance-session-user.vo'

const id = z.string().trim().min(1).max(128)
const evidence = z.string().trim().min(1).max(250)
export const batchScope = z.object({ ids: z.array(id).min(1).max(200) }).strict()
export const approvedBatch = batchScope.extend({
  batchId: id, approverId: id,
  entries: z.array(z.object({ maintenanceAccountId: id, fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    decision: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('bind'), userId: id, evidenceRef: evidence }).strict(),
      z.object({ kind: z.literal('create'), username: id, evidenceRef: evidence }).strict(),
      z.object({ kind: z.literal('freeze'), reason: evidence }).strict(),
    ]),
  }).strict()).min(1).max(200),
}).strict()

export type ApprovedBatch = z.infer<typeof approvedBatch>
type BatchResult = { batchId: string; status: 'applied' | 'already-applied';
  entries: { id: string; userId: string | null; status: 'BOUND' | 'FROZEN' }[] }
type Transport = 'cookie' | 'legacy-bearer'
type Identity = NonNullable<Awaited<ReturnType<MaintenanceIdentityRepository['forUsername']>>>

const sites = ['注塑', '压铸']
const text = (value: unknown) => typeof value === 'string' ? value.trim() : ''
const fingerprint = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const audienceOf = (transport: Transport): SessionAudience => transport === 'cookie' ? 'MAINTENANCE_COOKIE' : 'MAINTENANCE_LEGACY_BEARER'
const unique = <T>(values: T[]) => [...new Set(values)]
const aliases = (p: Record<string, unknown>) => [text(p.username), text(p.name), text(p.empNo)].filter(Boolean).map(x => x.toLowerCase())

export function maintenanceSites(payload: Record<string, unknown>): string[] {
  if (Array.isArray(payload.sites) && (payload.siteScopeExplicit || !payload.admin)) {
    return unique(payload.sites.filter((site): site is string => typeof site === 'string' && sites.includes(site)))
  }
  if (payload.admin) return [...sites]
  const site = text(payload.site) || '注塑'
  return sites.includes(site) ? [site] : []
}

export class MaintenanceAccessRevokedException extends ForbiddenException {
  constructor() { super('没有维护平台准入') }
}

@Injectable()
export class MaintenanceIdentityService {
  constructor(private readonly repository: MaintenanceIdentityRepository, private readonly auth: AuthService,
    private readonly credentials: CredentialService, private readonly audit: AuditService) {}

  async review(ids: string[]) {
    const input = batchScope.parse({ ids })
    return this.repository.review(async tx => (await this.reviewSnapshot(tx, input.ids)).entries)
  }

  async apply(input: ApprovedBatch, temporaryPasswords: ReadonlyMap<string, string>, freezeOnly = false): Promise<BatchResult> {
    const approved = approvedBatch.parse(input)
    const ordered = [...approved.entries].sort((a, b) => a.maintenanceAccountId.localeCompare(b.maintenanceAccountId, 'en'))
    const covered = unique(approved.ids).sort()
    if (covered.length !== approved.ids.length || ordered.length !== covered.length
      || ordered.map(item => item.maintenanceAccountId).sort().some((value, index) => value !== covered[index])
      || (freezeOnly && ordered.some(row => row.decision.kind !== 'freeze'))) {
      throw new BadRequestException('批次须逐项覆盖所有核验人员，每人一项')
    }
    const digest = fingerprint({ ...approved, ids: covered, entries: ordered, freezeOnly })
    const hashes = new Map<string, string>()
    for (const [rowId, password] of temporaryPasswords) {
      if (!ordered.some(row => row.maintenanceAccountId === rowId && row.decision.kind === 'create')) {
        throw new BadRequestException('临时密码只能用于本批次明确创建的账号')
      }
      hashes.set(rowId, await this.credentials.hashNew(password))
    }
    return this.repository.apply(async tx => {
      const existing = await tx.maintenanceIdentityBatch.findUnique({ where: { id: approved.batchId } })
      if (existing && existing.digest !== digest) throw new ConflictException('批次编号已对应另一份清单')
      const targetIds = ordered.flatMap(row => row.decision.kind === 'bind' ? [row.decision.userId] : [])
      const currentLinks = freezeOnly ? await tx.maintenanceIdentity.findMany({ where: { maintenanceAccountId: { in: covered } }, select: { userId: true } }) : []
      await this.auth.lockAccountChanges(tx, [approved.approverId, ...targetIds, ...currentLinks.flatMap(row => row.userId ? [row.userId] : [])])
      const operator = await this.auth.requireCredentialOperator(tx, approved.approverId)
      if (existing) return { ...(existing.result as Pick<BatchResult, 'entries'>), batchId: approved.batchId, status: 'already-applied' }
      if (new Set(targetIds).size !== targetIds.length) throw new ConflictException('同一主账号不能绑定多个维护人员')

      const current = await this.reviewSnapshot(tx, covered)
      const names = new Set<string>()
      const usernames = ordered.flatMap(({ decision }) => decision.kind === 'create' ? [decision.username] : [])
      const occupied = await this.auth.identityCandidates(tx, usernames, [], [])
      const items = ordered.map(row => {
        const reviewed = current.entries.find(entry => entry.id === row.maintenanceAccountId)
        const target = row.decision.kind === 'bind' ? row.decision.userId : undefined
        const candidate = reviewed?.candidates.find(item => item.id === target)
        if (!reviewed || row.fingerprint !== reviewed.fingerprint || (!freezeOnly && reviewed.status !== 'LEGACY')) {
          throw new ConflictException('核验记录已变化或已处置，请重新审核')
        }
        if (row.decision.kind !== 'freeze' && (reviewed.conflicts.includes('duplicate_employee_no')
          || reviewed.conflicts.includes('primary_disabled') || reviewed.conflicts.includes('duplicate_primary_employee_no'))) {
          throw new ConflictException('存在重复工号或停用冲突，请重新核验或冻结')
        }
        if (row.decision.kind === 'bind' && (!candidate?.moldAccess || !candidate.enabled || candidate.bound)) {
          throw new ConflictException('目标主账号未核验、已停用或已绑定')
        }
        if (reviewed.disabled && !reviewed.pending && row.decision.kind !== 'freeze') throw new ConflictException('停用记录须另行复核并冻结')
        const username = candidate?.username ?? (row.decision.kind === 'create' ? row.decision.username : '')
        if (username) {
          const key = username.toLowerCase()
          if (names.has(key) || current.uncoveredAliases.has(key)
            || (row.decision.kind === 'create' && occupied.some(x => x.username.toLowerCase() === key))) {
            throw new ConflictException('登录名与其他人员冲突，请核验后重新提交')
          }
          names.add(key)
        }
        if (row.decision.kind === 'create' && !hashes.has(row.maintenanceAccountId)) throw new BadRequestException('缺少一次性临时密码')
        return { ...row, reviewed }
      })
      await tx.maintenanceIdentityBatch.create({ data: { id: approved.batchId, digest, approverId: operator.id, result: {} } })
      const entries: BatchResult['entries'] = []
      for (const { maintenanceAccountId, decision, reviewed } of items) {
        const userId = decision.kind === 'freeze' ? reviewed.userId
          : decision.kind === 'bind' ? decision.userId : (await this.auth.createMaintenanceAccount(tx, {
            username: decision.username, displayName: reviewed.name, passwordHash: hashes.get(maintenanceAccountId)!,
          })).id
        const status = decision.kind === 'freeze' ? 'FROZEN' : 'BOUND'
        await this.repository.retireLegacy(tx, maintenanceAccountId, status === 'BOUND' && reviewed.pending)
        if (freezeOnly && userId) await this.auth.revokeMaintenanceSessions(tx, userId)
        const data = { userId, status, batchId: approved.batchId } as const
        await tx.maintenanceIdentity.upsert({ where: { maintenanceAccountId }, create: { ...data, maintenanceAccountId }, update: data })
        await this.audit.append(tx, { entity: 'maintenanceIdentity', entityId: maintenanceAccountId, action: decision.kind,
          actorId: operator.id, actorName: operator.displayName, changes: { batchId: approved.batchId, userId, decision } })
        entries.push({ id: maintenanceAccountId, userId, status })
      }
      await tx.maintenanceIdentityBatch.update({ where: { id: approved.batchId }, data: { result: { entries } } })
      return { batchId: approved.batchId, status: 'applied', entries }
    })
  }

  async signIn(input: LoginDto, transport: Transport, tx: Prisma.TransactionClient) {
    const identity = await this.repository.forUsername(tx, input.username.trim())
    if (!identity && transport === 'legacy-bearer') return null
    const personnel = this.requireBound(identity)
    const issued = await this.auth.issueSession(audienceOf(transport), personnel.userId, input, async context => {
      this.requireBound(await this.repository.forUser(context, personnel.userId))
    }, tx)
    return { ...issued, profile: this.profile(personnel, issued.user) }
  }

  async resolveSession(transport: Transport, digest: string, tx: Prisma.TransactionClient) {
    const actor = await this.auth.session(audienceOf(transport), digest, tx)
    const personnel = this.requireBound(await this.repository.forUser(tx, actor.id))
    return { actor, profile: this.profile(personnel, actor), proof: { audience: audienceOf(transport), digest } }
  }

  private requireBound(identity: Identity | null) {
    if (!identity?.userId || identity.status !== 'BOUND') throw new UnauthorizedException('维护平台账号或会话无效')
    const payload = identity.account.payload as Record<string, unknown>
    if (payload.disabled || !maintenanceSites(payload).length) throw new MaintenanceAccessRevokedException()
    return { id: identity.account.id, payload, userId: identity.userId }
  }

  private profile(personnel: ReturnType<MaintenanceIdentityService['requireBound']>, actor: CurrentUserVo): MaintenanceSessionUserVo {
    return { id: personnel.id, username: actor.username, name: text(personnel.payload.name),
      sites: maintenanceSites(personnel.payload), mustChangePassword: actor.mustChangePassword }
  }

  private async reviewSnapshot(tx: Prisma.TransactionClient, ids: string[]) {
    const [personnel, identities] = await Promise.all([this.repository.personnel(tx),
      tx.maintenanceIdentity.findMany({ select: { maintenanceAccountId: true, userId: true, status: true } })])
    const byPersonnel = new Map(identities.map(row => [row.maintenanceAccountId, row]))
    const byUser = new Set(identities.map(row => row.userId).filter(Boolean))
    const selected = new Set(ids)
    const rows = personnel.filter(row => selected.has(row.id))
    const users = await this.auth.identityCandidates(tx, rows.map(row => text(row.payload.username)).filter(Boolean),
      rows.map(row => text(row.payload.name)).filter(Boolean), rows.map(row => text(row.payload.empNo)).filter(Boolean))
    const entries = rows.map(({ id, payload }) => {
      const record = byPersonnel.get(id)
      const same = (a: unknown, b: unknown) => !!text(a) && text(a).toLowerCase() === text(b).toLowerCase()
      const matches = users.filter(user => same(payload.username, user.username) || same(payload.name, user.displayName)
        || same(payload.empNo, user.employeeNo))
      const duplicateEmployeeNo = !!text(payload.empNo) && personnel.some(row => row.id !== id && same(row.payload.empNo, payload.empNo))
      const duplicatePrimaryEmployeeNo = matches.filter(user => same(payload.empNo, user.employeeNo)).length > 1
      const conflicts = [matches.length > 1 && 'multiple_candidates', duplicateEmployeeNo && 'duplicate_employee_no',
        duplicatePrimaryEmployeeNo && 'duplicate_primary_employee_no', !!payload.disabled && 'maintenance_disabled',
        matches.some(user => !user.enabled) && 'primary_disabled'].filter(Boolean)
      return { id, name: text(payload.name), username: text(payload.username), employeeNo: text(payload.empNo),
        sites: maintenanceSites(payload), disabled: !!payload.disabled, pending: payload.pendingIdentityReview === true, userId: record?.userId ?? null,
        status: record?.status ?? 'LEGACY', conflicts,
        fingerprint: fingerprint({ id, payload, record, matches, duplicateEmployeeNo, bound: matches.map(x => byUser.has(x.id)) }),
        candidates: matches.map(({ id: userId, username, displayName, employeeNo, enabled, moldAccess }) => ({
          id: userId, username, displayName, employeeNo, enabled, moldAccess, bound: byUser.has(userId),
        })),
      }
    })
    const uncoveredAliases = new Set(personnel.filter(row => !selected.has(row.id) && !byPersonnel.has(row.id)
      && !row.payload.disabled).flatMap(row => aliases(row.payload)))
    return { entries, uncoveredAliases }
  }
}
