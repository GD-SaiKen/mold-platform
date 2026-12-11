// @vitest-environment jsdom
import { shallowMount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import NotificationsPage from '@/views/agent-notifications/index.vue'

it('links to the correct mold from a notification', () => {
  const page = shallowMount(NotificationsPage, {
    global: { stubs: {
      Crud: { template: '<div><slot name="col-moldCode" :row="{ moldId: \'mold-7\', moldCode: \'M-007\' }" /></div>' },
      RouterLink: { props: ['to'], template: '<a :href="\'/molds/\' + to.params.id"><slot /></a>' },
    } },
  })
  expect(page.get('a').attributes('href')).toBe('/molds/mold-7')
  expect(page.get('a').text()).toBe('M-007')
})
