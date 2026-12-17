/**
 * @file 维护平台业务请求
 * @description 按会话和厂区隔离标准接口响应
 * @author Codex
 * @date 2026-12-17
 */
import { useMaintenanceSession } from '@/stores/maintenance-session'
import { createRequestClient, RequestError } from '@/utils/request'

const MAINTENANCE_URL = '/maintenance/v2'
type RequestConfig = Parameters<ReturnType<typeof createRequestClient>['request']>[0]

export interface MaintenanceLedgerSummary {
  site: string
  today: string
  granularity: 'month'
  buckets: { key: string; orders: number }[]
  totals: { orders: number }
  missingMoldCount: number
}

export function useMaintenanceApi() {
  const session = useMaintenanceSession()
  const { request } = createRequestClient({}, {
    generation: session.siteGeneration,
    expireIfCurrent: session.expireSiteIfCurrent,
  })

  /**
   * 发出绑定到当前厂区的业务请求，撤权后重新核对维护身份。
   * @param site - 发起请求时所选厂区
   * @param config - 使用标准请求信封的业务接口配置
   */
  async function requestForSite<T>(site: string, config: RequestConfig): Promise<T> {
    const generation = session.siteGeneration()
    if (site !== session.site) throw new RequestError('', undefined, true)
    try {
      const data = await request<T>({
        ...config, params: { ...config.params, site },
        requestOptions: { ...config.requestOptions, showError: false },
      })
      if (generation !== session.siteGeneration()) throw new RequestError('', undefined, true)
      return data
    } catch (error) {
      if (error instanceof RequestError && error.status === 403 && generation === session.siteGeneration()) {
        await session.refreshAccess()
        throw new RequestError('', 403, true)
      }
      throw error
    }
  }

  function getLedgerSummary(site: string): Promise<MaintenanceLedgerSummary> {
    return requestForSite(site, { url: MAINTENANCE_URL + '/ledger-summary' })
  }

  return { requestForSite, getLedgerSummary }
}
