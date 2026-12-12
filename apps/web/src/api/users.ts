import type { CurrentUser } from './auth'
import { request, type Page } from '@/utils/request'

export interface UserOption {
  legacyRole?: string | null
  legacyPosition?: number | null
  id: string
  displayName: string
  roles: string[]
  repairTeam?: boolean
}

export type UserPermissionRow = CurrentUser & { roles: string[] }

export function getPermissions(page: number, pageSize: number) {
  return request<Page<UserPermissionRow>>({ url: '/users/permissions', params: { page, pageSize } })
}

export function getUserOptions() {
  return request<UserOption[]>({ url: '/users/options' })
}

export function resetPassword(id: string, temporaryPassword: string) {
  return request<{ ok: true }>({
    url: '/users/' + encodeURIComponent(id) + '/reset-password', method: 'POST', data: { temporaryPassword },
  })
}
