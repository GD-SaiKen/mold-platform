import { createApp, type App } from 'vue'
import LegacyAuth from './legacy-auth.vue'
import type { DisplayUser } from './client'

interface AuthViewOptions {
  title: string
  usernameHint: string
  loginHint: string
  passwordHint: string
  onUser: (user: DisplayUser | null) => void
  onError: (error: unknown) => void
  toast: (message: string) => void
}

export function createAuthView(root: HTMLElement, options: AuthViewOptions) {
  let app: App | undefined
  return (user: DisplayUser | null) => {
    app?.unmount()
    app = undefined
    if (!user || user.mustChangePwd) {
      app = createApp(LegacyAuth, { ...options, user })
      app.mount(root)
      return true
    }
    return false
  }
}
