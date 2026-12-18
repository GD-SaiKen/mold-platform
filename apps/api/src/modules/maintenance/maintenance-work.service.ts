/** 工作入口复用同一授权事务、字段投影及历史待办规则。 */
import { Injectable } from '@nestjs/common'
import { pagination } from '@/common/http/pagination.dto'
import { FindMaintenanceOrdersDto } from '@/modules/maintenance/dto/find-maintenance-orders.dto'
import { MaintenanceQueryRepository } from '@/modules/maintenance/persistence/maintenance-query.repository'
import { writeRoleOf } from './domain/maintenance-policy'
import { MaintenanceQueryService } from './maintenance-query.service'
import { MaintenanceRepository } from './maintenance.repository'
import { MaintenanceAccessService } from './maintenance-access.service'
import { maintenanceSites } from './maintenance-identity.service'

@Injectable()
export class MaintenanceWorkService {
  constructor(private readonly queries: MaintenanceQueryService, private readonly repository: MaintenanceQueryRepository,
    private readonly transactions: MaintenanceRepository, private readonly access: MaintenanceAccessService) {}

  page(digest: string, query: FindMaintenanceOrdersDto, kind: 'todos' | 'plans' | 'molds') {
    return this.transactions.run(false, async tx => {
      const access = await this.access.resolveAccess(tx, digest, query.site ?? '')
      const { personnel, permissions, site, today } = access
      const { skip: offset, take: limit } = pagination(query)
      const role = writeRoleOf(personnel, site)
      const scope = {
        site, today, reporter: personnel.name, personnelId: personnel.id, dept: personnel.dept || '',
        ownDepartment: query.mine === 'dept' ? (personnel.dept || '').trim() && personnel.dept || '' : undefined,
        canClaim: permissions.repair, canConfirm: permissions.confirm, canReport: permissions.report,
        canPlan: permissions.admin || (site === '压铸' ? role === '模房' : role === '计划'),
      }
      if (kind === 'molds') return { ...await this.repository.moldGroups(tx, scope, { ...query, limit, offset }),
        page: query.page, pageSize: query.pageSize, capabilities: permissions }
      const result = kind === 'todos'
        ? await this.repository.workTodos(tx, scope, { ...query, limit, offset })
        : await this.repository.page(tx, scope, { ...query, limit, offset })
      return { list: await this.queries.inSnapshot(tx).orderViews(result.repairs, access),
        total: result.total, page: query.page, pageSize: query.pageSize, capabilities: permissions }
    })
  }

  history(digest: string, moldKey: string, query: FindMaintenanceOrdersDto) {
    return this.queries.findOrders(digest, { ...query, moldNo: moldKey })
  }

  personnelOptions(digest: string, site: string) {
    return this.transactions.run(false, async tx => {
      await this.access.resolveAccess(tx, digest, site)
      const rows = await tx.maintenanceAccount.findMany({ select: { id: true, payload: true }, orderBy: { id: 'asc' } })
      return rows.flatMap(row => {
        const payload = row.payload as Record<string, unknown>
        return !payload.disabled && maintenanceSites(payload).includes(site)
          ? [{ id: row.id, name: String(payload.name || ''), dept: String(payload.dept || '') }] : []
      })
    })
  }
}
