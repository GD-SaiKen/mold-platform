import { ref } from 'vue'
import { defineStore } from 'pinia'
import { getCurrentUser, login, logout, type CurrentUser } from '@/api/auth'
import { RequestError } from '@/utils/request'

export const useSession = defineStore('session', () => {
  const user = ref<CurrentUser | null>(null)
  const loaded = ref(false)
  let pending: Promise<void> | undefined

  function restore() {
    if (loaded.value) return Promise.resolve()
    pending ??= getCurrentUser().then((current) => {
      user.value = current
      loaded.value = true
    }).catch((failure: unknown) => {
      if (!(failure instanceof RequestError) || failure.status !== 401) throw failure
      clear()
    }).finally(() => { pending = undefined })
    return pending
  }

  async function signIn(username: string, password: string) {
    user.value = await login(username, password)
    loaded.value = true
    return user.value
  }

  function clear() {
    user.value = null
    loaded.value = true
  }

  async function signOut() {
    await logout()
    clear()
  }

  return { user, restore, signIn, signOut, clear }
})
