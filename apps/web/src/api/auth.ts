import { request } from '@/utils/request'

export interface UserPermissions {
  admin: boolean
  canCreateMolds: boolean
  repairLeader: boolean
  repairTeam: boolean
  supervisorRoles: string[]
  fieldGrants: Record<string, string[]>
}

export interface CurrentUser {
  id: string
  displayName: string
  username: string
  roles?: string[]
  legacyRole?: string
  legacyPosition?: number
  mustChangePassword: boolean
  canManageCredentials: boolean
  permissions: UserPermissions
}

export function login(username: string, password: string) {
  return request<CurrentUser>({
    url: '/auth/login', method: 'POST', data: { username, password },
    requestOptions: { showSuccess: false, sessionExpiredOn401: false },
  })
}

export function getCurrentUser() {
  return request<CurrentUser>({
    url: '/auth/me', requestOptions: { showError: false, sessionExpiredOn401: false },
  })
}

export function logout() {
  return request<{ ok: true }>({ url: '/auth/logout', method: 'POST', requestOptions: { showSuccess: false, sessionExpiredOn401: false } })
}

export function changePassword(oldPassword: string, newPassword: string) {
  return request<{ ok: true }>({ url: '/auth/change-password', method: 'POST', data: { oldPassword, newPassword },
    requestOptions: { sessionExpiredOn401: false } })
}
