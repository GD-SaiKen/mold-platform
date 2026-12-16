import axios, { AxiosError, type AxiosRequestConfig, type AxiosResponse } from 'axios'
import { feedback } from './feedback'

interface RequestOptions {
  showSuccess?: boolean
  showError?: boolean
  successMessage?: string
  errorMessage?: string
  sessionExpiredOn401?: boolean
}

type RequestConfig = AxiosRequestConfig & { requestOptions?: RequestOptions }
type SessionRequestConfig = RequestConfig & { sessionGeneration?: number }
export interface SessionExpiry {
  generation(): number
  expireIfCurrent(generation: number): void
}
interface Envelope<T> {
  code: number
  data: T
  msg?: string
  message?: string
}

export interface Page<T> {
  list: T[]
  total: number
  page: number
  pageSize: number
}

export class RequestError extends Error {
  constructor(message: string, readonly status?: number, readonly stale = false) {
    super(message)
  }
}

let moldSession: SessionExpiry | undefined

export function configureSessionExpiry(session: SessionExpiry) {
  moldSession = session
}

export function createRequestClient(config: AxiosRequestConfig = {}, session?: SessionExpiry) {
  const transport = axios.create({
    baseURL: import.meta.env.VITE_API_BASE_URL ?? '/api',
    timeout: 15000,
    withCredentials: true,
    ...config,
  })
  transport.interceptors.response.use(async (response) => {
    const config = response.config as SessionRequestConfig
    if (isStale(config, session)) throw new RequestError('', response.status, true)
    const options = config.requestOptions
    if (response.config.responseType === 'blob') return response
    const envelope = response.data as Envelope<unknown>
    if (envelope?.code !== 200) {
      return handleError(envelope, response.status, config, session)
    }
    const method = response.config.method?.toLowerCase()
    if (options?.showSuccess ?? (method !== 'get' && method !== 'head')) {
      feedback('success', options?.successMessage || envelope.message || envelope.msg || '操作成功')
    }
    return { ...response, data: envelope.data }
  }, async (error: unknown) => {
    if (!(error instanceof AxiosError)) throw error
    let payload = error.response?.data
    if (payload instanceof Blob) {
      try { payload = JSON.parse(await payload.text()) } catch { payload = undefined }
    }
    return handleError(payload, error.response?.status, error.config as SessionRequestConfig | undefined, session)
  })

  function capture(input: RequestConfig): SessionRequestConfig {
    return { ...input, sessionGeneration: session?.generation() }
  }

  return {
    async request<T>(input: RequestConfig) {
      const response = await transport.request<T>(capture(input))
      return response.data
    },
    async download(input: RequestConfig) {
      const response = await transport.request<Blob, AxiosResponse<Blob>>(capture({ ...input, responseType: 'blob' }))
      return response.data
    },
  }
}

function isStale(config?: SessionRequestConfig, session?: SessionExpiry) {
  return config?.sessionGeneration !== undefined && config.sessionGeneration !== session?.generation()
}

function handleError(payload: Partial<Envelope<unknown>> | undefined, status: number | undefined, config?: SessionRequestConfig, session?: SessionExpiry): never {
  const options = config?.requestOptions
  const code = status && status >= 400 ? status : payload?.code ?? status
  const method = config?.method?.toUpperCase()
  const unknownWrite = method && !['GET', 'HEAD', 'OPTIONS'].includes(method) && (code === undefined || code >= 500)
  const message = options?.errorMessage || (unknownWrite ? '操作结果未确认，请先核对再重试'
    : payload?.message || payload?.msg || '请求失败，请稍后重试')
  const generation = config?.sessionGeneration
  const stale = isStale(config, session)
  if (!stale && code === 401 && generation !== undefined && options?.sessionExpiredOn401 !== false) session?.expireIfCurrent(generation)
  if (!stale && options?.showError !== false) feedback('error', message)
  throw new RequestError(stale ? '' : message, code, stale)
}

export const { request, download } = createRequestClient({}, {
  generation: () => moldSession?.generation() ?? 0,
  expireIfCurrent: generation => moldSession?.expireIfCurrent(generation),
})
