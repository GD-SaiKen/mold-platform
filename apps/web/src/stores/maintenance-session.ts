/**
 * @file 生产模具维护会话
 * @description 只管理维护平台 Cookie 和当前用户
 * @author Codex
 * @date 2026-12-16
 */
import { defineStore } from 'pinia'
import { createMaintenanceAuthApi } from '@/api/maintenance-auth'
import { createPlatformSession } from './platform-session'

export const useMaintenanceSession = defineStore('maintenance-session', () => {
  const api = createMaintenanceAuthApi({
    generation: (): number => session.generation(),
    expireIfCurrent: (generation): void => { session.expireIfCurrent(generation) },
  })
  const session = createPlatformSession(api)
  return session
})
