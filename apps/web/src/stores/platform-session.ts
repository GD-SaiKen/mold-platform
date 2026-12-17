/**
 * @file 平台会话状态机
 * @description 每一个平台独立记会话代次，并串行执行会改变 Cookie 的请求
 * @author Codex
 * @date 2026-12-16
 */
import { shallowRef } from 'vue'
import { RequestError } from '@/utils/request'

type SessionApi<T> = {
  me(): Promise<T>
  login(username: string, password: string): Promise<T>
  logout(): Promise<unknown>
  changePassword(oldPassword: string, newPassword: string): Promise<unknown>
}

export function createPlatformSession<T>(api: SessionApi<T>, onAuthForbidden?: (reload: () => Promise<void>) => Promise<void>) {
  const user = shallowRef<T | null>(null)
  let epoch = 0
  let loaded = false
  let pending: Promise<void> | undefined
  let mutation: Promise<unknown> | undefined

  function advance() {
    epoch += 1
    pending = undefined
  }

  function clear() {
    advance()
    user.value = null
    loaded = true
  }

  function expireIfCurrent(generation: number): boolean {
    if (generation !== epoch || mutation) return false
    clear()
    return true
  }

  function restore(force = false): Promise<void> {
    if (mutation) {
      const generation = epoch
      return mutation.catch(() => undefined).then(() => {
        if (!force || generation === epoch) return restore(force)
      })
    }
    if (pending) return pending
    if (loaded && !force) return Promise.resolve()
    return readIdentity()
  }

  function readIdentity(): Promise<void> {
    const generation = epoch
    const current = api.me().then(value => {
      if (generation !== epoch) return
      user.value = value
      loaded = true
    }).catch((error: unknown) => {
      if (generation !== epoch) return
      if (!(error instanceof RequestError) || error.status !== 401) throw error
      clear()
    }).finally(() => { if (pending === current) pending = undefined })
    pending = current
    return current
  }

  function transition<R>(work: () => Promise<R>): Promise<R> {
    const next = (mutation ?? Promise.resolve()).catch(() => undefined).then(async () => {
      advance()
      try { return await work() } finally { advance() }
    }).finally(() => { if (mutation === next) mutation = undefined })
    mutation = next
    return next
  }

  function signIn(username: string, password: string) {
    return transition(async () => {
      const current = await api.login(username, password)
      user.value = current
      loaded = true
      return current
    })
  }

  function signOut() {
    return transition(async () => {
      try { await api.logout() } catch (error) {
        await revalidateForbidden(error)
        if (!(error instanceof RequestError) || error.status !== 401) throw error
      }
      clear()
    })
  }

  function changePassword(oldPassword: string, newPassword: string) {
    return transition(async () => {
      try { await api.changePassword(oldPassword, newPassword) } catch (error) {
        await revalidateForbidden(error)
        if (error instanceof RequestError && error.status === 401) clear()
        throw error
      }
      clear()
    })
  }

  function revalidateForbidden(error: unknown) {
    if (error instanceof RequestError && error.status === 403 && !error.stale) {
      // 保持 Cookie 操作串行，避免用下一次登录签发的 Cookie 重验旧身份。
      return onAuthForbidden?.(readIdentity)
    }
  }

  return { user, restore, signIn, signOut, changePassword, clear, generation: () => epoch, expireIfCurrent }
}
