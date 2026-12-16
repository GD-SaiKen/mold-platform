import { Injectable } from '@nestjs/common'
import { CredentialService } from '@/modules/auth/credential.service'
import { digestSession } from '@/modules/auth/auth.service'
import { MaintenanceQueryService, type MaintenanceReadQueries } from './maintenance-query.service'
import { MaintenanceRepository, type MaintenanceState } from './maintenance.repository'

interface MaintenanceRequest {
  method: string
  url: string
  headers: { authorization?: string }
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
) => Promise<MaintenanceResponse> = require('./maintenance-rules.cjs')

@Injectable()
export class MaintenanceService {
  constructor(
    private readonly repository: MaintenanceRepository,
    private readonly credentials: CredentialService,
    private readonly queries: MaintenanceQueryService,
  ) {}

  async handle(request: MaintenanceRequest) {
    const url = new URL(request.url, 'http://localhost')
    const resource = url.pathname.slice('/api/maintenance/'.length)
    const authorization = request.headers.authorization ?? ''
    const digest = /^Bearer [a-f0-9]{48}$/.test(authorization) ? digestSession(authorization.slice(7)) : ''
    const writing = ['POST', 'PUT', 'DELETE'].includes(request.method)
    const queryRead = request.method === 'GET' && (
      /^repairs(?:\/[\w-]+)?$/.test(resource)
      || resource === 'stats' || resource === 'todo'
      || (resource === 'summary' && url.searchParams.get('view') === 'ledger')
      || (resource === 'export.csv' && url.searchParams.get('kind') !== 'summary')
    )
    const includeRepairs = !queryRead && !['login', 'logout', 'me', 'changepwd', 'bootstrap'].includes(resource)
      && (digest !== '' || writing)
    const includeAttendance = resource === 'attendance'
    const internalRequest = { ...request, url: '/api/' + resource + url.search }

    if (!digest && !(request.method === 'POST' && ['login', 'logout'].includes(resource))) {
      return { status: 401, headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: '{"error":"未登录"}' }
    }

    return this.repository.run(writing, async (tx) => {
      const state = await this.repository.read(tx, digest, includeRepairs, includeAttendance, writing)
      const next = writing ? structuredClone(state) : state
      const revocations = new Set<string>()
      const result = await handleMaintenance(internalRequest, next, this.credentials, revocations,
        queryRead ? this.queries.inSnapshot(tx) : undefined)
      if (writing && result.changed) await this.repository.save(tx, state, next, revocations)
      return result
    })
  }
}
