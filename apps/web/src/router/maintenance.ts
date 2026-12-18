/**
 * @file 生产模具维护路由
 * @description 识别维护域、控制维护会话和登录后返回
 * @author Codex
 * @date 2026-12-17
 */
import type { RouteLocationNormalized, RouteRecordRaw, Router } from 'vue-router'

import { useMaintenanceSession } from '@/stores/maintenance-session'
import { RequestError } from '@/utils/request'

const HOME = '/maintenance'
const authPage = () => import('@/views/maintenance-login/index.vue')

export const maintenanceRoutes: RouteRecordRaw[] = [
  { path: HOME + '/login', name: 'maintenance-login', component: authPage,
    meta: { maintenance: true, public: true, title: '维护登录' } },
  { path: HOME + '/change-password', name: 'maintenance-password', component: authPage,
    meta: { maintenance: true, title: '修改密码' } },
  {
    path: HOME, name: 'maintenance-home', component: () => import('@/layouts/maintenance-layout/index.vue'),
    meta: { maintenance: true, title: '工作台' },
    children: [
      { path: 'repairs', name: 'maintenance-repairs', component: () => import('@/views/maintenance-repairs/index.vue'),
        meta: { title: '工单台账' } },
      { path: 'todos', name: 'maintenance-todos', component: () => import('@/views/maintenance-todos/index.vue'), meta: { title: '我的待办' } },
      { path: 'plans', name: 'maintenance-plans', component: () => import('@/views/maintenance-plans/index.vue'), meta: { title: '修模计划' } },
      { path: 'molds', name: 'maintenance-molds', component: () => import('@/views/maintenance-molds/index.vue'), meta: { title: '按模追溯' } },
      { path: ':pathMatch(.*)*', redirect: { name: 'maintenance-home' } },
    ],
  },
]

/** 返回可直达的维护业务路径，保留书签参数和锚点。 */
export function intendedMaintenanceRoute(value: unknown, router: Router): string {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')) return HOME
  try {
    const pathname = value.split(/[?#]/, 1)[0]
    const decoded = decodeURIComponent(pathname)
    if (decoded.includes('\\') || /[\u0000-\u001f\u007f]/.test(decoded) ||
      decoded.split('/').some(segment => segment === '.' || segment === '..')) return HOME
    const target = router.resolve(value)
    if (!target.meta.maintenance || target.meta.public || target.name === 'maintenance-password' ||
      target.matched.some(record => record.redirect)) return HOME
    return target.fullPath
  } catch {
    return HOME
  }
}

export async function maintenanceRouteAccess(target: RouteLocationNormalized, router: Router) {
  if (target.meta.public) return true
  const session = useMaintenanceSession()
  const passwordPage = target.name === 'maintenance-password'
  const next = intendedMaintenanceRoute(passwordPage ? target.query.next : target.fullPath, router)
  try {
    await session.restore()
  } catch (error) {
    const unavailable = !(error instanceof RequestError && error.status === 403)
    return { name: 'maintenance-login', query: { next, connection: unavailable ? 'unavailable' : undefined } }
  }
  if (!session.user) return { name: 'maintenance-login', query: { next } }
  if (session.user.mustChangePassword && !passwordPage) return { name: 'maintenance-password', query: { next } }
  return true
}
