import { createPinia, setActivePinia } from 'pinia'
import { expect, it, vi } from 'vitest'
import type { CurrentUser } from '@/api/auth'
import { getCurrentUser, login, logout } from '@/api/auth'
import { useSession } from '@/stores/session'
import { RequestError } from '@/utils/request'
import { deferred } from '@/__test__/helpers/deferred'

vi.mock('@/api/auth', () => ({ getCurrentUser: vi.fn(), login: vi.fn(), logout: vi.fn() }))

const user = (id: string): CurrentUser => ({ id, username: id, displayName: id, canManageCredentials: false, mustChangePassword: false,
  permissions: { admin: false, canCreateMolds: false, repairLeader: false, repairTeam: false, supervisorRoles: [], fieldGrants: {} } })

it('does not overwrite a fresh sign-in with an older restore result', async () => {
  setActivePinia(createPinia())
  const stale = deferred<CurrentUser>()
  vi.mocked(getCurrentUser).mockReturnValueOnce(stale.promise)
  vi.mocked(login).mockResolvedValueOnce(user('fresh'))
  const store = useSession()
  const restoration = store.restore()
  await store.signIn('fresh', 'secret')
  stale.resolve(user('stale'))
  await restoration
  expect(store.user?.id).toBe('fresh')
})

it('does not start a new login until its platform logout response has arrived', async () => {
  setActivePinia(createPinia())
  const logoutResponse = deferred<{ ok: true }>()
  const logoutStarted = deferred<void>()
  vi.mocked(login).mockReset().mockResolvedValueOnce(user('prior')).mockResolvedValueOnce(user('next'))
  vi.mocked(logout).mockImplementationOnce(() => {
    logoutStarted.resolve()
    return logoutResponse.promise
  })
  const store = useSession()
  await store.signIn('prior', 'secret')
  const exit = store.signOut()
  await logoutStarted.promise
  const signIn = store.signIn('next', 'secret')
  await Promise.resolve()
  expect(login).toHaveBeenCalledTimes(1)
  logoutResponse.resolve({ ok: true })
  await Promise.all([exit, signIn])
  expect(store.user?.id).toBe('next')
})

it('preserves the signed-in user if logout gets a 503', async () => {
  setActivePinia(createPinia())
  vi.mocked(login).mockResolvedValueOnce(user('signed-in'))
  vi.mocked(logout).mockRejectedValueOnce(new RequestError('服务暂未就绪', 503))
  const store = useSession()
  await store.signIn('signed-in', 'secret')
  await expect(store.signOut()).rejects.toMatchObject({ status: 503 })
  expect(store.user?.id).toBe('signed-in')
})
