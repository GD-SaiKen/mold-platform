import { createRouter, createWebHistory } from 'vue-router'
import { useSession } from '@/stores/session'
import { intendedRoute, routeAccess } from './access'

declare module 'vue-router' {
  interface RouteMeta {
    title?: string
    public?: boolean
    admin?: boolean
  }
}

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/login', name: 'login', component: () => import('@/views/login/index.vue'), meta: { public: true, title: '登录' } },
    {
      path: '/change-password', name: 'change-password',
      component: () => import('@/views/change-password/index.vue'), meta: { title: '修改密码' },
    },
    { path: '/index.html', redirect: '/molds' },
    { path: '/repair.html', redirect: '/repairs' },
    { path: '/repair', redirect: '/repairs' },
    {
      path: '/', component: () => import('@/layouts/default-layout/index.vue'), redirect: '/molds',
      children: [
        { path: 'molds', name: 'molds', component: () => import('@/views/molds/index.vue'), meta: { title: '新模台账' } },
        { path: 'molds/achievement', name: 'mold-achievement', component: () => import('@/views/mold-achievement/index.vue'), meta: { title: '新模达成率' } },
        { path: 'molds/:id', name: 'mold-detail', component: () => import('@/views/mold-detail/index.vue'), meta: { title: '模具详情' } },
        {
          path: 'agent/write-proposals/:id', name: 'agent-write-proposal',
          component: () => import('@/views/agent-write-proposal/index.vue'), meta: { title: '工序草稿确认' },
        },
        {
          path: 'agent/notifications', name: 'agent-notifications',
          component: () => import('@/views/agent-notifications/index.vue'), meta: { title: '站内提醒' },
        },
        { path: 'repairs', name: 'repairs', component: () => import('@/views/repairs/index.vue'), meta: { title: '维修台账' } },
        { path: 'repairs/:id', name: 'repair-detail', component: () => import('@/views/repair-detail/index.vue'), meta: { title: '维修单详情' } },
        { path: 'repair-molds', name: 'repair-molds', component: () => import('@/views/repair-molds/index.vue'), meta: { title: '按模号查询' } },
        { path: 'repair-stats', name: 'repair-stats', component: () => import('@/views/repair-stats/index.vue'), meta: { title: '维修统计' } },
        {
          path: 'users/permissions', name: 'permissions',
          component: () => import('@/views/user-permissions/index.vue'), meta: { admin: true, title: '权限一览' },
        },
      ],
    },
    { path: '/:pathMatch(.*)*', redirect: '/molds' },
  ],
})

router.beforeEach(async (target) => {
  const session = useSession()
  if (target.name === 'login') return true
  try {
    await session.restore()
  } catch {
    return { name: 'login', query: { next: intendedRoute(target.fullPath), connection: 'unavailable' } }
  }
  return routeAccess(target, session.user)
})
router.afterEach((target) => {
  document.title = [target.meta.title, '模具进度与维修平台'].filter(Boolean).join(' · ')
})

export default router
