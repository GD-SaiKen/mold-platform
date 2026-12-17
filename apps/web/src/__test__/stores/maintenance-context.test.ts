// @vitest-environment jsdom

import type { AxiosAdapter } from 'axios'

import axios, { AxiosError } from 'axios'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, expect, it, vi } from 'vitest'

import { deferred } from '@/__test__/helpers/deferred'
import { useMaintenanceSession } from '@/stores/maintenance-session'
import { setFeedback } from '@/utils/feedback'

const originalAdapter = axios.defaults.adapter
const profile = { id: 'synthetic-person', username: 'synthetic-user', name: '测试人员',
  sites: ['注塑', '压铸'], mustChangePassword: false }

function connect(respond: (endpoint: string, site?: string) => Promise<{ code: number; data?: unknown; message?: string }>) {
  const adapter: AxiosAdapter = async config => {
    const data = await respond(config.url ?? '', config.params?.site)
    const response = { config, data, status: data.code, statusText: '', headers: {} }
    if (data.code >= 400) throw new AxiosError(data.message, undefined, config, undefined, response)
    return response
  }
  axios.defaults.adapter = adapter
  setActivePinia(createPinia())
  return useMaintenanceSession()
}

function summary(site: string) {
  return { code: 200, data: { site, today: '2026-12-17', granularity: 'month',
    buckets: [], totals: { orders: 0 }, missingMoldCount: 0 } }
}

afterEach(() => {
  axios.defaults.adapter = originalAdapter
  sessionStorage.clear()
  setFeedback(() => undefined)
})

it.each([200, 401])('lateSiteResponse: ignores delayed injection status %i after selecting die casting', async status => {
  const late = deferred<void>()
  const feedback = vi.fn()
  setFeedback(feedback)
  const store = connect(async (endpoint, site) => {
    if (endpoint.endsWith('/me')) return { code: 200, data: profile }
    if (site === '注塑') {
      await late.promise
      if (status === 401) return { code: status, message: '旧厂区会话失效' }
    }
    return summary(site ?? '')
  })
  await store.restore()
  const first = store.selectSite('注塑')
  await store.selectSite('压铸')
  late.resolve()
  await first

  const visibleSites = store.summary ? [store.summary.site] : []
  expect(visibleSites).toEqual(['压铸'])
  expect(store.user).toEqual(profile)
  expect(feedback).not.toHaveBeenCalled()
})

it('clears old site data and retries a 503 at the selected site', async () => {
  let unavailable = true
  const store = connect(async (endpoint, site) => {
    if (endpoint.endsWith('/me')) return { code: 200, data: profile }
    if (site === '压铸' && unavailable) return { code: 503, message: '维护服务暂不可用' }
    return summary(site ?? '')
  })
  await store.restore()
  await store.selectSite('注塑')
  await store.selectSite('压铸')
  expect(store.summary ?? null).toBeNull()
  expect(store.summaryError).toBe('维护服务暂不可用')
  expect(store.user).toEqual(profile)
  unavailable = false
  await store.selectSite('压铸')
  expect(store.summary?.site).toBe('压铸')
})

it('masks old authorization before a forced profile refresh and retries a profile 503', async () => {
  const validation = deferred<void>()
  const started = deferred<void>()
  let meRequests = 0
  const store = connect(async (endpoint, site) => {
    if (endpoint.endsWith('/me')) {
      meRequests += 1
      if (meRequests === 1) return { code: 200, data: profile }
      if (meRequests === 2) {
        started.resolve()
        await validation.promise
        return { code: 503, message: '身份服务暂不可用' }
      }
      return { code: 200, data: { ...profile, sites: ['注塑'] } }
    }
    if (site === '压铸') return { code: 403, message: '厂区授权已变更' }
    return summary(site ?? '')
  })
  await store.restore()
  await store.selectSite('注塑')
  const forbidden = store.selectSite('压铸')
  await Promise.race([started.promise, forbidden])
  expect(store.site ?? null).toBeNull()
  expect(store.summary ?? null).toBeNull()
  expect(store.availableSites).toEqual([])
  validation.resolve()
  await forbidden

  expect(store.user).toEqual(profile)
  expect(store.accessError).toBe('身份服务暂不可用')
  await store.refreshAccess()
  expect(store.availableSites).toEqual(['注塑'])
})

it('ignores a previous account’s 401 after signing in to the same site', async () => {
  const late = deferred<void>()
  const nextUser = { ...profile, id: 'new-person', username: 'new-user' }
  let orderRequests = 0
  const store = connect(async (endpoint, site) => {
    if (endpoint.endsWith('/me')) return { code: 200, data: profile }
    if (endpoint.endsWith('/login')) return { code: 200, data: nextUser }
    if (++orderRequests === 1) {
      await late.promise
      return { code: 401, message: '上一账号会话失效' }
    }
    return summary(site ?? '')
  })
  await store.restore()
  const oldRequest = store.selectSite('注塑')
  await store.signIn(nextUser.username, 'test-password')
  await store.selectSite('注塑')
  late.resolve()
  await oldRequest
  expect(store.user).toEqual(nextUser)
  expect(store.summary?.site).toBe('注塑')
})

it('keeps the latest summary when two requests target the same site', async () => {
  const late = deferred<void>()
  let orderRequests = 0
  const store = connect(async (endpoint, site) => {
    if (endpoint.endsWith('/me')) return { code: 200, data: profile }
    const orders = ++orderRequests
    if (orders === 1) await late.promise
    const result = summary(site ?? '')
    return { ...result, data: { ...result.data, totals: { orders } } }
  })
  await store.restore()
  const first = store.selectSite('注塑')
  await store.selectSite('注塑')
  late.resolve()
  await first
  expect(store.summary?.totals.orders).toBe(2)
})

it('recovers the pending site summary when logout disconnects', async () => {
  const late = deferred<void>()
  let orderRequests = 0
  const store = connect(async (endpoint, site) => {
    if (endpoint.endsWith('/me')) return { code: 200, data: profile }
    if (endpoint.endsWith('/logout')) return { code: 503 }
    if (++orderRequests === 1) await late.promise
    return summary(site ?? '')
  })
  await store.restore()
  const pending = store.selectSite('注塑')
  await expect(store.signOut()).rejects.toMatchObject({ status: 503 })
  late.resolve()
  await pending
  expect(store.user).toEqual(profile)
  await vi.waitFor(() => expect(store.summary?.site).toBe('注塑'))
  expect(store.summaryLoading).toBe(false)
})
