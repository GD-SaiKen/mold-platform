// @vitest-environment jsdom

import type { AxiosAdapter } from 'axios'

import axios, { AxiosError } from 'axios'
import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, h } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { expect, it, vi } from 'vitest'

import { deferred } from '@/__test__/helpers/deferred'
import { maintenanceRoutes } from '@/router/maintenance'
import { useMaintenanceSession } from '@/stores/maintenance-session'

it.each([
  ['summaryRetry', '重试汇总不会丢弃正在加载的列表'],
  ['siteIntent', '清除深链期间点回当前厂区时保留页码和打开的详情'],
  ['initialSiteDeepLink', '首次选择厂区保留无厂区深链的页码和详情'],
  ['initialTodosDeepLink', '待办首次选厂保留详情'],
  ['initialPlansDeepLink', '计划首次选厂保留详情'],
  ['initialMoldsDeepLink', '模具首次选厂保留详情'],
  ['crossTodosSite', '待办跨厂清除旧详情和页码'],
  ['crossPlansSite', '计划跨厂清除旧详情和页码'],
  ['crossMoldsSite', '模具跨厂清除旧详情和页码'],
  ['linkedTodosSite', '待办合法压铸深链恢复目标厂区'],
  ['linkedPlansSite', '计划合法压铸深链恢复目标厂区'],
  ['linkedMoldsSite', '模具合法压铸深链恢复目标厂区'],
  ['staleTodosSite', '待办切厂后迟到详情不得覆盖'],
  ['stalePlansSite', '计划切厂后迟到详情不得覆盖'],
  ['staleMoldsSite', '模具切厂后迟到详情不得覆盖'],
  ['drillMolds', '模具归集真实钻取历史请求并返回归集重置页码'],
  ['pageWithoutSummary', '汇总失败时显示 20 条，翻页后仍能按深链加载工单详情'],
] as const)('%s: %s', { timeout: 60_000 }, async (scenario, _description) => {
  const requests: { url: string; page?: number }[] = []
  const firstPage = deferred<void>()
  const navigation = deferred<void>()
  const navigationStarted = deferred<void>()
  const delayedDetail = deferred<void>()
  const orders = Array.from({ length: 25 }, (_, i) => ({
    id: 'unit-' + i, no: '单据-' + i, status: '待接单', sla: {}, judge: {}, perms: [],
    log: [{ action: '单位测试历史' }],
  }))
  const adapter: AxiosAdapter = async config => {
    const url = config.url ?? ''
    const page = config.params?.page as number | undefined
    requests.push({ url, page })
    if (scenario.startsWith('stale') && url.endsWith('/unit-24')) await delayedDetail.promise
    if (scenario === 'summaryRetry' && url.endsWith('/repairs') && page === 1) await firstPage.promise
    const status = url.endsWith('ledger-summary') ? 503 : 200
    const data = url.endsWith('/me')
      ? { id: 'unit-person', username: 'unit', name: '测试', sites: ['注塑', '压铸'], mustChangePassword: false }
      : url.endsWith('/personnel-options') ? []
        : url.endsWith('/molds') ? { list: [{ moldKey: '00/A', orderCount: 25 }], total: 1, page, pageSize: 20 }
          : url.endsWith('/unit-24') ? orders[24]
        : { list: page === 1 ? orders.slice(0, 20) : page === 2 ? orders.slice(20) : [],
          total: 25, page, pageSize: 20 }
    const response = { config, data: { code: status, data, message: '汇总失败' }, status, statusText: '', headers: {} }
    if (status === 503) throw new AxiosError('汇总失败', undefined, config, undefined, response)
    return response
  }
  const previous = axios.defaults.adapter
  axios.defaults.adapter = adapter
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
  const pinia = createPinia()
  setActivePinia(pinia)
  const router = createRouter({ history: createMemoryHistory(), routes: maintenanceRoutes })
  const session = useMaintenanceSession()
  let root: ReturnType<typeof mount> | undefined
  try {
    const initial = scenario.startsWith('initial')
    const cross = scenario.startsWith('cross')
    const linked = scenario.startsWith('linked')
    const stale = scenario.startsWith('stale')
    const resource = scenario.includes('Todos') ? 'todos' : scenario.includes('Plans') ? 'plans'
      : scenario.includes('Molds') ? 'molds' : 'repairs'
    await session.restore()
    if (initial) sessionStorage.clear()
    else await session.selectSite('注塑')
    await router.push(scenario === 'siteIntent' ? '/maintenance/repairs?site=注塑&page=2&id=unit-24'
      : linked ? `/maintenance/${resource}?site=压铸&page=2&id=unit-24`
          : scenario === 'drillMolds' ? '/maintenance/molds' : initial || cross || stale ? `/maintenance/${resource}?page=2&id=unit-24` : '/maintenance/repairs')
    root = mount(defineComponent(() => () => h(RouterView)), {
      attachTo: document.body, global: { plugins: [pinia, router, ElementPlus] },
    })
    await flushPromises()
    if (scenario === 'drillMolds') {
      expect(requests.some(({ url }) => url.endsWith('/molds'))).toBe(true)
      const link = root.findAll('a').find(link => link.attributes('aria-label') === '追溯 00/A')!
      await link.trigger('click'); await flushPromises()
      expect(router.currentRoute.value.query.moldKey).toBe('00/A')
      expect(requests.some(({ url }) => url.endsWith('/molds/00%2FA/repairs'))).toBe(true)
      expect(document.body.textContent).toContain('单据-0')
      await router.push({ query: { ...router.currentRoute.value.query, page: '2' } }); await flushPromises()
      const back = root.findAll('a').find(link => link.text() === '返回模具归集')!
      await back.trigger('click'); await flushPromises()
      expect(router.currentRoute.value.query.moldKey).toBeUndefined()
      expect(router.currentRoute.value.query.page).toBeUndefined()
      expect(requests.filter(({ url }) => url.endsWith('/molds')).length).toBeGreaterThan(1)
      await router.push({ query: { moldKey: '00/A' } }); await flushPromises()
      await root.findAll('.maintenance-layout__sites button')[1]!.trigger('click'); await flushPromises()
      expect(router.currentRoute.value.query.moldKey).toBeUndefined()
      return
    }
    if (stale) {
      expect(requests.some(({ url }) => url.endsWith('/unit-24'))).toBe(true)
      await root.findAll('.maintenance-layout__sites button')[1]!.trigger('click')
      await flushPromises()
      delayedDetail.resolve()
      await flushPromises()
      expect(session.site).toBe('压铸')
      expect(router.currentRoute.value.query.id).toBeUndefined()
      expect(document.body.textContent).not.toContain('单位测试历史')
      return
    }
    if (linked) {
      expect(session.site).toBe('压铸')
      expect(router.currentRoute.value.query).toEqual({ site: '压铸', page: '2', id: 'unit-24' })
      expect(requests.some(({ url }) => url.endsWith('/unit-24'))).toBe(true)
      expect(document.body.textContent).toContain('单位测试历史')
      return
    }
    if (initial) {
      expect(session.site).toBeNull()
      expect(requests.some(({ url }) => url.endsWith('/unit-24'))).toBe(false)
      const injection = root.findAll('.maintenance-layout__sites button')[0]!
      await injection.trigger('click')
      await flushPromises()
      expect(session.site).toBe('注塑')
      expect(router.currentRoute.value.query).toEqual({ page: '2', id: 'unit-24' })
      expect(requests.some(({ url }) => url.endsWith('/unit-24'))).toBe(true)
      expect(document.body.textContent).toContain('单位测试历史')
      return
    }
    if (cross) {
      expect(document.body.textContent).toContain('单位测试历史')
      await root.findAll('.maintenance-layout__sites button')[1]!.trigger('click')
      await flushPromises()
      expect(session.site).toBe('压铸')
      expect(router.currentRoute.value.query.id).toBeUndefined()
      expect(router.currentRoute.value.query.page).toBeUndefined()
      expect(document.body.textContent).not.toContain('单位测试历史')
      return
    }
    expect(root.text()).toContain('汇总失败')
    if (scenario === 'siteIntent') {
      const detailRoute = { ...router.currentRoute.value.query }
      expect(detailRoute).toEqual({ site: '注塑', page: '2', id: 'unit-24' })
      expect(document.body.textContent).toContain('单位测试历史')
      router.beforeEach(async to => {
        if (!to.query.page) {
          navigationStarted.resolve()
          await navigation.promise
        }
      })
      const [injection, casting] = root.findAll('.maintenance-layout__sites button')
      await casting.trigger('click')
      await navigationStarted.promise
      await injection.trigger('click')
      navigation.resolve()
      await flushPromises()
      expect(session.site).toBe('注塑')
      expect(router.currentRoute.value.query).toEqual(detailRoute)
      expect(document.body.textContent).toContain('单位测试历史')
      expect(requests.filter(({ url }) => url.endsWith('/repairs')).map(request => request.page)).toEqual([2])
      return
    }
    if (scenario === 'summaryRetry') {
      await root.get('.maintenance-layout__context [role="alert"] button').trigger('click')
      expect(requests.filter(({ url }) => url.endsWith('ledger-summary'))).toHaveLength(2)
      firstPage.resolve()
      await flushPromises()
    }
    const visibleRows = root.findAll('a[aria-label^="详情 "]')
    expect(visibleRows).toHaveLength(20)
    if (scenario === 'summaryRetry') return
    await root.get('.btn-next').trigger('click')
    await flushPromises()
    expect(root.findAll('a[aria-label^="详情 "]')).toHaveLength(5)
    expect(requests.filter(({ url }) => url.endsWith('ledger-summary'))).toHaveLength(1)
    await router.push('/maintenance/repairs?page=2&id=unit-24')
    await flushPromises()
    expect(document.body.textContent).toContain('单位测试历史')
    await router.push('/maintenance/repairs?page=100')
    await flushPromises()
    expect(router.currentRoute.value.query.page).toBe('2')
    expect(root.findAll('a[aria-label^="详情 "]')).toHaveLength(5)
    expect(requests.filter(({ url }) => url.endsWith('/repairs')).map(request => request.page)).toEqual([1, 2, 100, 2])
  } finally {
    delayedDetail.resolve()
    root?.unmount()
    axios.defaults.adapter = previous
    vi.unstubAllGlobals()
    sessionStorage.clear()
  }
})
