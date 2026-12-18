/** 维护写入只传业务命令，不发送列表快照。 */
import type { Page } from '@/utils/request'
import type { LedgerQuery, OrderItem } from './maintenance-ledger'
import { useMaintenanceApi } from './maintenance'

export interface OrderCommand {
  kind: 'create' | 'update' | 'delete' | 'claim' | 'urge' | 'accept'
  site: string
  id?: string
  version?: number
  fields?: Record<string, string | number | null>
}
export interface OrderResult { id: string; version: number; operation: string }
export interface WorkPage extends Page<OrderItem> {
  capabilities: { report: boolean; repair: boolean; confirm: boolean; manage: boolean; admin: boolean }
}
export function useMaintenanceWorkApi() {
  const { requestForSite } = useMaintenanceApi()
  function submitOrder(command: OrderCommand): Promise<OrderResult> {
    const action = { claim: 'claims', urge: 'urges', accept: 'acceptances' }
    const path = '/maintenance/v2/repairs' + (command.id ? '/' + encodeURIComponent(command.id) : '')
    const suffix = command.kind in action ? '/' + action[command.kind as keyof typeof action] : ''
    return requestForSite(command.site, { url: path + suffix,
      method: command.kind === 'update' ? 'PATCH' : command.kind === 'delete' ? 'DELETE' : 'POST',
      data: { ...command.fields, site: command.site, ...(command.version === undefined ? {} : { version: command.version }) } })
  }
  function listWork(kind: 'todos' | 'plans' | 'molds', { site, ...params }: LedgerQuery): Promise<WorkPage> {
    return requestForSite(site, { url: '/maintenance/v2/' + kind, params })
  }
  function personnelOptions(site: string): Promise<{ id: string; name: string; dept: string }[]> {
    return requestForSite(site, { url: '/maintenance/v2/personnel-options' })
  }
  async function moldGroups({ site, ...params }: LedgerQuery): Promise<Page<{ id: string; moldKey: string; orderCount: number }>> {
    const result = await requestForSite<Page<{ moldKey: string; orderCount: number }>>(site, { url: '/maintenance/v2/molds', params })
    return { ...result, list: result.list.map(row => ({ ...row, id: row.moldKey })) }
  }
  function moldHistory(key: string, { site, ...params }: LedgerQuery): Promise<WorkPage> {
    return requestForSite(site, { url: '/maintenance/v2/molds/' + encodeURIComponent(key) + '/repairs', params })
  }
  return { submitOrder, listWork, personnelOptions, moldGroups, moldHistory }
}
