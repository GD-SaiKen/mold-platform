import type { CurrentUser } from '@/api/auth'
import type { UserOption } from '@/api/users'
import { download, request, type Page, RequestError } from '@/utils/request'
import { businessToday } from './presentation'

const quiet = { showSuccess: false, showError: false, sessionExpiredOn401: false }

export function read<T>(url: string, params?: object) {
  return request<T>({ url, params, requestOptions: quiet })
}

export function write<T = unknown>(method: 'POST' | 'PATCH' | 'DELETE', url: string, data?: object) {
  return request<T>({ method, url, data, requestOptions: quiet })
}

export async function readPages<T>(url: string, params?: object, maxPages = Infinity) {
  const pageSize = 100
  const fetchPage = (page: number) => read<Page<T>>(url, { ...params, page, pageSize })
  const first = await fetchPage(1)
  const list = [...first.list]
  const lastPage = Math.min(maxPages, Math.ceil(first.total / pageSize))
  for (let page = 2; page <= lastPage; page++) {
    const { list: items } = await fetchPage(page)
    list.push(...items)
  }
  return { list, total: first.total }
}

function displayUser(user: CurrentUser) {
  return { ...user.permissions, id: user.id, username: user.username, name: user.displayName, role: user.legacyRole ?? user.roles?.[0] ?? '',
    mustChangePwd: user.mustChangePassword }
}

export type DisplayUser = ReturnType<typeof displayUser>

export async function restoreSession() {
  try {
    return displayUser(await read<CurrentUser>('/auth/me'))
  } catch (error) {
    if (error instanceof RequestError && error.status === 401) return null
    throw error
  }
}

export async function login(username: string, password: string) {
  return displayUser(await write<CurrentUser>('POST', '/auth/login', { username, password }))
}

export async function changePassword(username: string, oldPassword: string, newPassword: string) {
  await write('POST', '/auth/legacy-change-password', { oldPassword, newPassword })
  return login(username, newPassword)
}

export async function logout() {
  try {
    await write('POST', '/auth/logout')
  } catch (error) {
    if (!(error instanceof RequestError) || error.status !== 401) throw error
  }
}

export function weeklyReport() {
  const date = businessToday()
  return download({ url: '/molds/weekly-report', requestOptions: quiet, timeout: 120000 })
    .then((file) => ({ file, filename: '新模进度周报-' + date + '.xlsx' }))
}

export function userOptions() {
  return read<UserOption[]>('/users/options')
}

export function accountId(people: UserOption[], name: string, role?: string) {
  if (!name) return null
  const matches = people.filter((person) => person.displayName === name && (!role || person.roles.includes(role)))
  if (matches.length !== 1) throw new Error(matches.length ? '存在同名人员：' + name : '找不到该人员：' + name)
  return matches[0].id
}
