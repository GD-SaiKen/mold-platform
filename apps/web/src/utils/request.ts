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
  constructor(message: string, readonly status?: number) {
    super(message)
  }
}

let onSessionExpired: () => void = () => undefined

export function configureSessionExpiry(handler: typeof onSessionExpired) {
  onSessionExpired = handler
}

export function createRequestClient(config: AxiosRequestConfig = {}) {
  const transport = axios.create({
    baseURL: import.meta.env.VITE_API_BASE_URL ?? '/api',
    timeout: 15000,
    withCredentials: true,
    ...config,
  })
  transport.interceptors.response.use(async (response) => {
    const options = (response.config as RequestConfig).requestOptions
    if (response.config.responseType === 'blob') return response
    const envelope = response.data as Envelope<unknown>
    if (envelope?.code !== 200) {
      return handleError(envelope, response.status, options)
    }
    const method = response.config.method?.toLowerCase()
    if (options?.showSuccess ?? (method !== 'get' && method !== 'head')) {
      feedback('success', options?.successMessage || envelope.message || envelope.msg || '操作成功')
    }
    return { ...response, data: envelope.data }
  }, async (error: unknown) => {
    if (!(error instanceof AxiosError)) throw error
    const options = (error.config as RequestConfig | undefined)?.requestOptions
    let payload = error.response?.data
    if (payload instanceof Blob) {
      try { payload = JSON.parse(await payload.text()) } catch { payload = undefined }
    }
    return handleError(payload, error.response?.status, options)
  })

  return {
    async request<T>(input: RequestConfig) {
      const response = await transport.request<T>(input)
      return response.data
    },
    async download(input: RequestConfig) {
      const response = await transport.request<Blob, AxiosResponse<Blob>>({ ...input, responseType: 'blob' })
      return response.data
    },
  }
}

function handleError(payload: Partial<Envelope<unknown>> | undefined, status?: number, options?: RequestOptions): never {
  const message = options?.errorMessage || payload?.message || payload?.msg || '请求失败，请稍后重试'
  const code = payload?.code ?? status
  if (code === 401 && options?.sessionExpiredOn401 !== false) onSessionExpired()
  if (options?.showError !== false) feedback('error', message)
  throw new RequestError(message, code)
}

export const { request, download } = createRequestClient()
