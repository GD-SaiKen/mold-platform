import { defineStore } from 'pinia'
import { changePassword, getCurrentUser, login, logout } from '@/api/auth'
import { createPlatformSession } from './platform-session'

export const useSession = defineStore('session', () => createPlatformSession({
  me: getCurrentUser, login, logout, changePassword: (oldPassword, newPassword) => changePassword(oldPassword, newPassword),
}))
