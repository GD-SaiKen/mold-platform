// @vitest-environment jsdom
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, expect, it, vi } from 'vitest'
import MaintenancePlanCell from '@/components/maintenance-order-form/maintenance-plan-cell.vue'
import type { OrderDetail } from '@/api/maintenance-ledger'
import { reactive } from 'vue'
import { RequestError } from '@/utils/request'
const mocks = vi.hoisted(() => ({ submit: vi.fn(), get: vi.fn(), session: { site: '注塑' } }))
vi.mock('@/api/maintenance-work', () => ({ useMaintenanceWorkApi: () => ({ submitOrder: mocks.submit }) }))
vi.mock('@/api/maintenance-ledger', () => ({ useMaintenanceLedgerApi: () => ({ getOrder: mocks.get }) }))
vi.mock('@/stores/maintenance-session', () => ({ useMaintenanceSession: () => reactive(mocks.session) }))
function deferred() { let resolve!: (value: unknown) => void; const promise = new Promise(r => { resolve = r }); return { promise, resolve } }
function order(id = 'one', perms = ['reqDate', 'priority']) { return { id, version: 1, reqDate: '2026-12-01', priority: '普通', perms } as OrderDetail }
beforeEach(() => { setActivePinia(createPinia()); vi.clearAllMocks(); mocks.session.site = '注塑' })
it('priority在保存进行中禁用，避免尚未提交的新选择被刷新丢弃', async () => {
  const pending = deferred(); mocks.submit.mockReturnValue(pending.promise)
  const wrapper = mount(MaintenancePlanCell, { props: { order: order(), field: 'priority', label: '优先级' } })
  await wrapper.get('select').setValue('特急')
  expect(wrapper.get('select').attributes('disabled')).toBeDefined()
  pending.resolve({}); await flushPromises(); wrapper.unmount()
})
it('同厂区替换row清除busy，旧请求完成不触发saved', async () => {
  const pending = deferred(); mocks.submit.mockReturnValue(pending.promise)
  const wrapper = mount(MaintenancePlanCell, { props: { order: order(), field: 'reqDate', label: '日期' } })
  await wrapper.get('input').setValue('2026-12-02'); await wrapper.get('input').trigger('keydown', { key: 'Enter' })
  expect(wrapper.get('input').attributes('disabled')).toBeDefined()
  await wrapper.setProps({ order: order('two') })
  expect(wrapper.get('input').attributes('disabled')).toBeUndefined()
  pending.resolve({}); await flushPromises()
  expect(wrapper.emitted('saved')).toBeUndefined(); wrapper.unmount()
})
it('无服务端可写字段时仅展示文字且不提供写入控件', () => {
  const wrapper = mount(MaintenancePlanCell, { props: { order: order('readonly', []), field: 'reqDate', label: '日期' } })
  expect(wrapper.find('input').exists()).toBe(false); expect(wrapper.find('select').exists()).toBe(false)
  expect(wrapper.text()).toContain('2026-12-01'); expect(mocks.submit).not.toHaveBeenCalled(); wrapper.unmount()
})
it('切厂后旧保存成功不触发saved', async () => {
  const pending = deferred(); mocks.submit.mockReturnValue(pending.promise)
  const wrapper = mount(MaintenancePlanCell, { props: { order: order(), field: 'reqDate', label: '日期' } })
  await wrapper.get('input').setValue('2026-12-02'); await wrapper.get('input').trigger('keydown', { key: 'Enter' })
  reactive(mocks.session).site = '压铸'; await flushPromises()
  pending.resolve({}); await flushPromises()
  expect(wrapper.emitted('saved')).toBeUndefined(); expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  wrapper.unmount()
})
it('409最新详情迟到且同厂已换行，不回填旧冲突或草稿', async () => {
  const pending = deferred(); mocks.submit.mockRejectedValue(new RequestError('冲突', 409)); mocks.get.mockReturnValue(pending.promise)
  const wrapper = mount(MaintenancePlanCell, { props: { order: order(), field: 'reqDate', label: '日期' } })
  await wrapper.get('input').setValue('2026-12-02'); await wrapper.get('input').trigger('keydown', { key: 'Enter' }); await flushPromises()
  await wrapper.setProps({ order: order('two') })
  pending.resolve({ ...order(), version: 2, reqDate: '2026-12-03' }); await flushPromises()
  expect(wrapper.find('[role="alert"]').exists()).toBe(false)
  expect((wrapper.get('input').element as HTMLInputElement).value).toBe('2026-12-01')
  expect(wrapper.emitted('saved')).toBeUndefined(); wrapper.unmount()
})
