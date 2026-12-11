// @vitest-environment jsdom
import { flushPromises, shallowMount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { getWriteProposal, decideWriteProposal } from '@/api/agent'
import WriteProposalPage from '@/views/agent-write-proposal/index.vue'

vi.mock('vue-router', () => ({ useRoute: () => ({ params: { id: 'proposal' } }) }))
vi.mock('@/api/agent', () => ({ getWriteProposal: vi.fn(), decideWriteProposal: vi.fn() }))

it('shows the saved values and submits once after manual confirmation', async () => {
  const draft = {
    id: 'proposal', status: 'pending', moldId: 'mold-1', moldCode: 'M-01', stageCode: 'S90',
    stageName: '试模打样', expiresAt: '2026-12-11T12:00:00Z',
    changes: { progress: { from: 15, to: 100 }, planDate: { from: '2026-12-12', to: null } },
  } as const
  vi.mocked(getWriteProposal).mockResolvedValue(draft)
  let finish!: () => void
  vi.mocked(decideWriteProposal).mockImplementation(() => new Promise((resolve) => {
    finish = () => resolve({ ...draft, status: 'applied', result: { id: 'stage-1', updated: true } })
  }))
  const page = shallowMount(WriteProposalPage, {
    global: {
      directives: { loading: () => undefined },
      stubs: {
        ElAlert: true,
        ElButton: { template: '<button><slot /></button>' }, ElTag: { template: '<span><slot /></span>' }, RouterLink: true,
        BaseDialog: {
          props: ['modelValue'],
          emits: ['confirm'],
          template: '<div v-if="modelValue"><slot /><button id="dialog-confirm" @click="$emit(\'confirm\')">确定</button></div>',
        },
      },
    },
  })
  await flushPromises()
  expect(getWriteProposal).toHaveBeenCalledWith('proposal')
  expect(page.text()).toContain('15%')
  expect(page.text()).toContain('100%')
  expect(page.text()).toContain('清空')
  expect(decideWriteProposal).not.toHaveBeenCalled()
  await page.get('button').trigger('click')
  expect(decideWriteProposal).not.toHaveBeenCalled()
  await page.get('#dialog-confirm').trigger('click')
  await page.get('#dialog-confirm').trigger('click')
  expect(decideWriteProposal).toHaveBeenCalledTimes(1)
  expect(decideWriteProposal).toHaveBeenCalledWith('proposal', 'confirm')
  finish()
  await flushPromises()
  expect(page.text()).toContain('已写入')
  expect(page.find('button').exists()).toBe(false)
})
