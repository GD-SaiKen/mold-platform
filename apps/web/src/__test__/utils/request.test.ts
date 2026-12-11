import { AxiosError, type AxiosAdapter } from 'axios'
import { describe, expect, it, vi } from 'vitest'
import { setFeedback } from '@/utils/feedback'
import { createRequestClient } from '@/utils/request'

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
})
