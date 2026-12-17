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

export function useMaintenanceApi(isCurrent = () => true) {
  const session = useMaintenanceSession()
  // 汇总重试只让旧汇总失效，不影响共用厂区上下文的其他请求。
  const generationForRequest = () => isCurrent() ? session.siteGeneration() : -1
  const { request, download } = createRequestClient({}, {
    generation: generationForRequest,
    expireIfCurrent: session.expireSiteIfCurrent,
  })

  /** 同一厂区的 JSON 与文件读取使用相同的会话检查。 */
  async function readForSite<T>(site: string, config: RequestConfig, read: (input: RequestConfig) => Promise<T>): Promise<T> {
    const generation = generationForRequest()
    if (site !== session.site) throw new RequestError('', undefined, true)
    try {
      const data = await read({
        ...config, params: { ...config.params, site },
        requestOptions: { ...config.requestOptions, showError: false },
      })
      if (generation !== generationForRequest()) throw new RequestError('', undefined, true)
      return data
    } catch (error) {
      if (error instanceof RequestError && error.status === 403 && generation === generationForRequest()) {
        await session.refreshAccess()
        throw new RequestError('', 403, true)
      }
      throw error
    }
  }

  function requestForSite<T>(site: string, config: RequestConfig): Promise<T> {
    return readForSite(site, config, request<T>)
  }

  function downloadForSite(site: string, config: RequestConfig): Promise<Blob> {
    return readForSite(site, config, download)
  }

  function getLedgerSummary(site: string): Promise<MaintenanceLedgerSummary> {
    return requestForSite(site, { url: MAINTENANCE_URL + '/ledger-summary' })
  }

  return { requestForSite, downloadForSite, getLedgerSummary }
}
