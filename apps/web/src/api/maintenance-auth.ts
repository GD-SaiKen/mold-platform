/**
 * @file 维护平台标准 Cookie 认证客户端
 * @description 不读取旧页的 Bearer 令牌，独立处理维护会话失效
 * @author Codex
 * @date 2026-12-16
 */
import { createRequestClient, type SessionExpiry } from '@/utils/request'

export interface MaintenanceSessionUser {
  id: string
  username: string
  name: string
  sites: string[]
  mustChangePassword: boolean
}

export function createMaintenanceAuthApi(session: SessionExpiry) {
  const { request } = createRequestClient({}, session)
  const authAction = { showSuccess: false, sessionExpiredOn401: false }
  return {
    me: () => request<MaintenanceSessionUser>({
      url: '/maintenance/auth/me', requestOptions: { showError: false },
    }),
    login: (username: string, password: string) => request<MaintenanceSessionUser>({
      url: '/maintenance/auth/login', method: 'POST', data: { username, password }, requestOptions: authAction,
    }),
    logout: () => request<{ ok: true }>({ url: '/maintenance/auth/logout', method: 'POST', requestOptions: authAction }),
    changePassword: (oldPassword: string, newPassword: string) => request<{ ok: true }>({
      url: '/maintenance/auth/change-password', method: 'POST', data: { oldPassword, newPassword },
      requestOptions: { sessionExpiredOn401: false },
    }),
  }
}
