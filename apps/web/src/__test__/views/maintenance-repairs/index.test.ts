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
  ['pageWithoutSummary', '汇总失败时显示 20 条，翻页后仍能按深链加载工单详情'],
] as const)('%s: %s', { timeout: 60_000 }, async (scenario, _description) => {
  const requests: { url: string; page?: number }[] = []
  const firstPage = deferred<void>()
  const navigation = deferred<void>()
  const navigationStarted = deferred<void>()
  const orders = Array.from({ length: 25 }, (_, i) => ({
    id: 'unit-' + i, no: '单据-' + i, status: '待接单', sla: {}, judge: {}, perms: [],
    log: [{ action: '单位测试历史' }],
  }))
  const adapter: AxiosAdapter = async config => {
    const url = config.url ?? ''
    const page = config.params?.page as number | undefined
    requests.push({ url, page })
    if (scenario === 'summaryRetry' && url.endsWith('/repairs') && page === 1) await firstPage.promise
    const status = url.endsWith('ledger-summary') ? 503 : 200
    const data = url.endsWith('/me')
      ? { id: 'unit-person', username: 'unit', name: '测试', sites: ['注塑', '压铸'], mustChangePassword: false }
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
    await session.restore()
    await session.selectSite('注塑')
    await router.push(scenario === 'siteIntent' ? '/maintenance/repairs?site=注塑&page=2&id=unit-24' : '/maintenance/repairs')
    root = mount(defineComponent(() => () => h(RouterView)), {
      attachTo: document.body, global: { plugins: [pinia, router, ElementPlus] },
    })
    await flushPromises()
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
    root?.unmount()
    axios.defaults.adapter = previous
    vi.unstubAllGlobals()
    sessionStorage.clear()
  }
})
