import { HttpException, Injectable } from '@nestjs/common'
import { CredentialService } from '@/modules/auth/credential.service'
import { AuthService, digestSession } from '@/modules/auth/auth.service'
import type { ChangePasswordDto, LoginDto } from '@/modules/auth/dto/credentials.dto'
import type { MaintenanceSessionUserVo } from '@/modules/maintenance/vo/maintenance-session-user.vo'
import { MaintenanceAccessRevokedException, MaintenanceIdentityService } from './maintenance-identity.service'
import { MaintenanceQueryService, type MaintenanceReadQueries } from './maintenance-query.service'
import { MaintenanceRepository, type MaintenanceState } from './maintenance.repository'
import { capabilitiesOf, policyFor, type MaintenancePolicyFunctions, writeRoleOf } from './domain/maintenance-policy'
import { statusOf } from './domain/maintenance-status'
import { MaintenanceCommandService, type OrderCommand } from './maintenance-command.service'
import { MaintenanceAccessService } from './maintenance-access.service'
import { createMaintenanceRules } from './maintenance-read-rules'

interface MaintenanceRequest {
  method: string
  url: string
  headers: { authorization?: string; cookie?: string }
  body: Record<string, unknown>
}

interface MaintenanceResponse {
  status: number
  headers: Record<string, string>
  body: Buffer | string
  changed: boolean
}

const handleMaintenance: (
  request: MaintenanceRequest,
  state: MaintenanceState,
  credentials: CredentialService,
  revocations: Set<string>,
  queries?: MaintenanceReadQueries,
  identity?: MaintenanceSessionUserVo,
  policy?: MaintenancePolicyFunctions,
) => Promise<MaintenanceResponse> = require('./maintenance-rules.cjs')

/** TypeScript 域模块注入旧分派器：状态、能力与字段授权与新版详情共用同一实现。 */
const maintenancePolicy: MaintenancePolicyFunctions = { statusOf, policyFor, capabilitiesOf, writeRoleOf }

export const maintenanceCookie = 'maintenance_session'

export function maintenanceCookieDigest(cookie: string | undefined): string {
  const entry = cookie?.split(';').map(value => value.trim()).find(value => value.startsWith(maintenanceCookie + '='))
  const token = entry?.slice(maintenanceCookie.length + 1) ?? ''
  return /^[a-f0-9]{64}$/.test(token) ? digestSession(token) : ''
}

function legacyJson(status: number, body: object) {
  return { status, headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify(body), changed: false }
}

@Injectable()
export class MaintenanceService {
  constructor(
    private readonly repository: MaintenanceRepository,
    private readonly credentials: CredentialService,
    private readonly queries: MaintenanceQueryService,
    private readonly identities: MaintenanceIdentityService,
    private readonly auth: AuthService,
    private readonly commands: MaintenanceCommandService,
    private readonly access: MaintenanceAccessService,
  ) {}

  async login(input: LoginDto) {
    const issued = await this.repository.run(true, tx => this.identities.signIn(input, 'cookie', tx))
    return { token: issued!.token, profile: issued!.profile }
  }

  async me(digest: string) {
    return this.repository.run(false, async tx => (await this.identities.resolveSession('cookie', digest, tx)).profile)
  }

  async logout(digest: string) {
    return this.repository.run(true, async tx => {
      await this.identities.resolveSession('cookie', digest, tx)
      return this.auth.logout('MAINTENANCE_COOKIE', digest, tx)
    })
  }

  async changePassword(digest: string, input: ChangePasswordDto) {
    return this.repository.run(true, async tx => {
      const { actor, proof } = await this.identities.resolveSession('cookie', digest, tx)
      return this.auth.changePassword(actor, input, proof, false, tx)
    })
  }

  async handle(request: MaintenanceRequest) {
    const url = new URL(request.url, 'http://localhost')
    const resource = url.pathname.slice('/api/maintenance/'.length)
    const authorization = request.headers.authorization
    const transport = authorization === undefined ? 'cookie' : 'legacy-bearer'
    const digest = transport === 'cookie' ? maintenanceCookieDigest(request.headers.cookie)
      : /^Bearer [a-f0-9]{48}$/.test(authorization ?? '') ? digestSession(authorization!.slice(7)) : ''
    const writing = ['POST', 'PUT', 'DELETE'].includes(request.method)
    const orderMatch = resource.match(/^repairs(?:\/([\w-]+)(?:\/(claim|urge|accept))?)?$/)
    const orderWriting = writing && !!orderMatch
    const queryRead = request.method === 'GET' && (
      /^repairs(?:\/[\w-]+)?$/.test(resource)
      || resource === 'stats' || resource === 'todo'
      || (resource === 'summary' && url.searchParams.get('view') === 'ledger')
      || (resource === 'export.csv' && url.searchParams.get('kind') !== 'summary')
    )
    const includeRepairs = !orderWriting && !queryRead && !['login', 'logout', 'me', 'changepwd', 'bootstrap'].includes(resource)
      && (digest !== '' || writing)
    const includeAttendance = resource === 'attendance'
    const internalRequest = { ...request, url: '/api/' + resource + url.search }

    if (!digest && !(request.method === 'POST' && ['login', 'logout'].includes(resource))) {
      return { status: 401, headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: '{"error":"未登录"}' }
    }

    return this.repository.run(writing, async (tx) => {
      const state = await this.repository.read(tx, transport === 'legacy-bearer' ? digest : '', includeRepairs, includeAttendance, writing)
      const next = writing ? structuredClone(state) : state
      const revocations = new Set<string>()
      let identity: MaintenanceSessionUserVo | undefined
      try {
        if (request.method === 'POST' && resource === 'login') {
          const { username, password } = request.body
          if (typeof username !== 'string' || typeof password !== 'string' || username.length > 128 || password.length > 1024) {
            return legacyJson(401, { error: '用户名或密码错误' })
          }
          const issued = await this.identities.signIn({ username, password }, 'legacy-bearer', tx)
          if (issued) {
            const me = await handleMaintenance({ ...internalRequest, method: 'GET', url: '/api/me' }, next,
              this.credentials, revocations, undefined, issued.profile, maintenancePolicy)
            if (me.status !== 200) throw new Error('维护身份映射失败')
            return legacyJson(200, { token: issued.token, user: JSON.parse(me.body.toString()).user })
          }
        } else if (digest && !state.sessions[digest]) {
          if (resource === 'logout' && request.method === 'POST') {
            return legacyJson(200, await this.auth.logout(transport === 'cookie' ? 'MAINTENANCE_COOKIE' : 'MAINTENANCE_LEGACY_BEARER', digest, tx))
          }
          const session = await this.identities.resolveSession(transport, digest, tx)
          identity = session.profile
          if (resource === 'changepwd' && request.method === 'POST') {
            const { oldPassword, newPassword } = request.body
            if (typeof oldPassword !== 'string' || oldPassword.length > 1024 || typeof newPassword !== 'string') {
              return legacyJson(400, { error: '请输入有效的新旧密码' })
            }
            await this.auth.changePassword(session.actor, { oldPassword, newPassword }, session.proof, false, tx)
            return legacyJson(200, { ok: true, reloginRequired: true })
          }
        }
      } catch (error) {
        if (error instanceof MaintenanceAccessRevokedException) {
          return legacyJson(error.getStatus(), { error: error.message, code: 'MAINTENANCE_ACCESS_REVOKED' })
        }
        if (error instanceof HttpException && error.getStatus() < 500) return legacyJson(error.getStatus(), { error: error.message })
        throw error
      }
      if (orderWriting) {
        try {
          const validMethod = orderMatch![2] ? request.method === 'POST'
            : orderMatch![1] ? ['PUT', 'DELETE'].includes(request.method) : request.method === 'POST'
          if (!validMethod) return legacyJson(405, { error: '请求方法不受支持' })
          const person = next.users.find(p => p.id === (identity?.id ?? next.sessions[digest]?.userId))
          if (!person) return legacyJson(401, { error: '未登录' })
          const site = String(request.body.site || url.searchParams.get('site') || '')
          const access = this.access.forPersonnel(person.id, { ...person, mustChangePwd: identity ? identity.mustChangePassword : person.mustChangePwd }, site)
          const kind = orderMatch![2] || (request.method === 'POST' && !orderMatch![1] ? 'create' : request.method === 'PUT' ? 'update' : request.method === 'DELETE' ? 'delete' : '')
          if (!kind) return legacyJson(405, { error: '请求方法不受支持' })
          const result = await this.commands.execute(tx, access, { kind: kind as OrderCommand['kind'], id: orderMatch![1], body: request.body })
          return legacyJson(200, { ...result, repair: createMaintenanceRules({ users: next.users.map(p => ({ name: String(p.name || ''), dept: String(p.dept || '') })) }, access.today).repairView(access.personnel, result.repair),
            log: Array.isArray(result.repair.log) ? result.repair.log.slice(-30).reverse() : [] })
        } catch (error) {
          if (error instanceof HttpException && error.getStatus() < 500) return legacyJson(error.getStatus(), { error: error.message })
          throw error
        }
      }
      const result = await handleMaintenance(internalRequest, next, this.credentials, revocations,
        queryRead ? this.queries.inSnapshot(tx) : undefined, identity, maintenancePolicy)
      if (writing && result.changed) await this.repository.save(tx, state, next, revocations)
      return result
    })
  }
}
