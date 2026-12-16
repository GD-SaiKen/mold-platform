import { AxiosError, type AxiosAdapter } from 'axios'
import { describe, expect, it, vi } from 'vitest'
import { setFeedback } from '@/utils/feedback'
import { createRequestClient } from '@/utils/request'
import { deferred } from '@/__test__/helpers/deferred'

describe('API request handling', () => {
  it('returns the list data and reports a failed request once', async () => {
    const show = vi.fn()
    setFeedback(show)
    const adapter: AxiosAdapter = async (config) => {
      const data = { code: 200, data: { list: [], total: 0, page: 1, pageSize: 10 }, msg: 'success' }
      if (config.url === '/invalid') {
        throw new AxiosError('Bad request', 'ERR_BAD_REQUEST', config, undefined,
          { status: 400, statusText: 'Bad request', data: { message: '请检查输入' }, headers: {}, config })
      }
      return { status: 200, statusText: 'OK', data, headers: {}, config }
    }
    const client = createRequestClient({ adapter })
    expect(await client.request({ url: '/molds', requestOptions: { showSuccess: false } }))
      .toEqual({ list: [], total: 0, page: 1, pageSize: 10 })
    await expect(client.request({ url: '/invalid' })).rejects.toMatchObject({ status: 400 })
    expect(show).toHaveBeenCalledExactlyOnceWith('error', '请检查输入')
  })

  it('ignoresStaleResponseAndPreservesOtherSession', async () => {
    let epoch = 1
    const expireA = vi.fn()
    const expireB = vi.fn()
    let status = 401
    let sent = 0
    const inbound = deferred<void>()
    const adapter: AxiosAdapter = async config => {
      sent += 1
      if (config.url === '/slow') await inbound.promise
      throw new AxiosError('failed', 'ERR_BAD_REQUEST', config, undefined,
        { status, statusText: 'failed', data: { code: status }, headers: {}, config })
    }
    const a = createRequestClient({ adapter }, { generation: () => epoch, expireIfCurrent: generation => {
      if (generation === epoch) expireA()
    } })
    const b = createRequestClient({ adapter }, { generation: () => 1, expireIfCurrent: expireB })
    const stale = a.request({ url: '/slow' }).catch((error: unknown) => error)
    epoch += 1
    inbound.resolve()
    expect(await stale).toMatchObject({ status: 401 })
    expect(expireA).not.toHaveBeenCalled()
    await expect(a.request({ url: '/business' })).rejects.toMatchObject({ status: 401 })
    expect(expireA).toHaveBeenCalledTimes(1)
    expect(expireB).not.toHaveBeenCalled()
    await expect(b.request({ url: '/login', method: 'POST', requestOptions: { sessionExpiredOn401: false } })).rejects.toMatchObject({ status: 401 })
    status = 503
    await expect(b.request({ url: '/write', method: 'POST' })).rejects.toMatchObject({ status: 503, message: expect.stringContaining('先核对') })
    expect(expireB).not.toHaveBeenCalled()
    expect(sent).toBe(4)
  })

  it('does not deliver successful data from a previous session', async () => {
    let generation = 1
    const inbound = deferred<void>()
    const adapter: AxiosAdapter = async config => {
      await inbound.promise
      return { status: 200, statusText: 'OK', data: { code: 200, data: { private: true } }, headers: {}, config }
    }
    const client = createRequestClient({ adapter }, { generation: () => generation, expireIfCurrent: vi.fn() })
    const result = client.request({ url: '/slow' })
    generation += 1
    inbound.resolve()
    await expect(result).rejects.toMatchObject({ stale: true })
  })
})
