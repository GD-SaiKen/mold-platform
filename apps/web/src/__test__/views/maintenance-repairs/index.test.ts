// @vitest-environment jsdom

import type { AxiosAdapter } from 'axios'

import axios, { AxiosError } from 'axios'
import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus from 'element-plus'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent, h } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { expect, it, vi } from 'vitest'

import { maintenanceRoutes } from '@/router/maintenance'
import { useMaintenanceSession } from '@/stores/maintenance-session'

it('pageWithoutSummary: 汇总失败时显示 20 条，翻页后仍能按深链加载工单详情', { timeout: 60_000 }, async () => {
  const requests: { url: string; page?: number }[] = []
  const orders = Array.from({ length: 25 }, (_, i) => ({
    id: 'unit-' + i, no: '单据-' + i, status: '待接单', sla: {}, judge: {}, perms: [],
    log: [{ action: '单位测试历史' }],
  }))
  const adapter: AxiosAdapter = async config => {
    const url = config.url ?? ''
    const page = config.params?.page as number | undefined
    requests.push({ url, page })
    const status = url.endsWith('ledger-summary') ? 503 : 200
    const data = url.endsWith('/me')
      ? { id: 'unit-person', username: 'unit', name: '测试', sites: ['注塑'], mustChangePassword: false }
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
    await router.push('/maintenance/repairs')
    root = mount(defineComponent(() => () => h(RouterView)), {
      attachTo: document.body, global: { plugins: [pinia, router, ElementPlus] },
    })
    await flushPromises()
    expect(root.text()).toContain('汇总失败')
    const visibleRows = root.findAll('a[aria-label^="详情 "]')
    expect(visibleRows).toHaveLength(20)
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
