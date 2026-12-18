// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { expect, it, vi } from 'vitest'
import { useLedger } from '@/views/maintenance-repairs/use-ledger'
const mocks = vi.hoisted(() => ({ exportOrders: vi.fn().mockResolvedValue(new Blob(['csv'])) }))
vi.mock('@/api/maintenance-ledger', () => ({ useMaintenanceLedgerApi: () => ({ exportOrders: mocks.exportOrders }) }))
vi.mock('@/api/maintenance-work', () => ({ useMaintenanceWorkApi: () => ({}) }))
vi.mock('@/stores/maintenance-session', () => ({ useMaintenanceSession: () => ({ site: '注塑' }) }))
vi.mock('@/utils/save-file', () => ({ saveFile: vi.fn() }))
it.each(['0007', 'fallback/00 A'])('历史导出使用精确moldKey %s，而非归集前的moldNo筛选', async key => {
  mocks.exportOrders.mockClear()
  const component = defineComponent({ setup() { const ledger = useLedger(); return () => h('button', { onClick: ledger.exportCsv }, '导出') } })
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/molds', name: 'maintenance-molds', component }] })
  await router.push({ path: '/molds', query: { moldKey: key, moldNo: 'other', mine: 'dept', q: '批次' } })
  const wrapper = mount(component, { global: { plugins: [router] } })
  await wrapper.get('button').trigger('click')
  expect(mocks.exportOrders).toHaveBeenCalledWith('注塑', { moldNo: key, mine: 'dept', q: '批次' })
  wrapper.unmount()
})
