// @vitest-environment jsdom
import { flushPromises, shallowMount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { useRoute } from 'vue-router'
import { getAchievement } from '@/api/molds'
import AchievementPage from '@/views/mold-achievement/index.vue'

vi.mock('vue-router', async () => {
  const { reactive } = await import('vue')
  const route = reactive({ query: { year: '2001', month: '4', dimension: 'stage' } })
  return { useRoute: () => route }
})
vi.mock('@/api/molds', () => ({
  getAchievement: vi.fn(), downloadAchievement: vi.fn(), downloadWeeklyReport: vi.fn(),
}))

it('opens the year, month and dimension from an analysis evidence link', async () => {
  vi.mocked(getAchievement).mockResolvedValue({
    total: { planned: 0, onTime: 0, late: 0, unfinished: 0, overdue: 0, rate: null, completionRate: null },
    quality: { missingPlan: 0, invalidPlan: 0, completedWithoutPlan: 0 },
    month: [], person: [], personMonth: [], stage: [],
  })
  const page = shallowMount(AchievementPage, {
    global: {
      directives: { loading: () => undefined },
      stubs: {
        ElForm: true, ElFormItem: true, ElInputNumber: true, ElSelect: true, ElOption: true, ElButton: true,
        ElTabs: { props: ['modelValue'], template: '<div :data-dimension="modelValue"><slot /></div>' },
        ElTabPane: true, ElAlert: true,
      },
    },
  })
  await flushPromises()
  expect(getAchievement).toHaveBeenCalledWith({ year: 2001, month: 4 })
  expect(page.get('[data-dimension]').attributes('data-dimension')).toBe('stage')

  useRoute().query = { year: '2002', month: '13', dimension: 'person' }
  await flushPromises()
  expect(getAchievement).toHaveBeenLastCalledWith({ year: 2002, month: undefined })
  expect(page.get('[data-dimension]').attributes('data-dimension')).toBe('person')
})
