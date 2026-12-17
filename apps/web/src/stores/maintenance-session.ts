/**
 * @file 生产模具维护会话
 * @description 管理维护平台 Cookie、当前身份和厂区上下文
 * @author Codex
 * @date 2026-12-16
 */
import type { MaintenanceLedgerSummary } from '@/api/maintenance'

import { defineStore } from 'pinia'
import { computed, ref, shallowRef, watch } from 'vue'

import { useMaintenanceApi } from '@/api/maintenance'
import { createMaintenanceAuthApi } from '@/api/maintenance-auth'
import { RequestError } from '@/utils/request'

import { createPlatformSession } from './platform-session'

export const useMaintenanceSession = defineStore('maintenance-session', () => {
  const api = createMaintenanceAuthApi({
    generation: (): number => session.generation(),
    expireIfCurrent: (generation): void => { session.expireIfCurrent(generation) },
  })
  const session = createPlatformSession(api, reload => validateAccess(reload, true))
  const site = ref<string | null>(null)
  const summary = shallowRef<MaintenanceLedgerSummary | null>(null)
  const summaryLoading = ref(false)
  const summaryError = ref('')
  const accessChecking = ref(false)
  const accessError = ref('')
  const accessBlocked = ref(false)
  const availableSites = computed(() => accessBlocked.value || session.user.value?.mustChangePassword
    ? [] : session.user.value?.sites ?? [])

  let requestGeneration = 0
  let summarySequence = 0
  let sessionGeneration = session.generation()
  let validationGeneration: number | undefined

  /** 为传输层合并会话代次和厂区请求序号。 */
  function siteGeneration() {
    const current = session.generation()
    if (current !== sessionGeneration) {
      sessionGeneration = current
      requestGeneration += 1
    }
    return requestGeneration
  }

  function resetSite() {
    requestGeneration += 1
    site.value = null
    summary.value = null
    summaryLoading.value = false
    summaryError.value = ''
  }

  /** 记住当前标签页中此账号的选择；恢复前须重新核对准入。 */
  function rememberSite(value?: string) {
    const user = session.user.value
    if (!user) return null
    const key = 'maintenance-site:' + user.id
    try {
      if (value === '') sessionStorage.removeItem(key)
      else if (value) sessionStorage.setItem(key, value)
      return sessionStorage.getItem(key)
    } catch {
      return null
    }
  }

  watch(session.user, (user, previous) => {
    if (user?.id === previous?.id && !user?.mustChangePassword) return
    resetSite()
    accessBlocked.value = false
    accessChecking.value = false
    accessError.value = ''
  }, { flush: 'sync' })

  /** 切换厂区并加载汇总，迟到结果只能在对应请求里结束。 */
  async function selectSite(next: string): Promise<void> {
    if (!availableSites.value.includes(next)) return
    if (site.value !== next) {
      resetSite()
      site.value = next
      rememberSite(next)
    }
    return retrySummary()
  }

  async function retrySummary(): Promise<void> {
    const currentSite = site.value
    if (!currentSite) return
    summaryLoading.value = true
    summaryError.value = ''
    const sequence = ++summarySequence
    const generation = siteGeneration()
    const isCurrent = () => sequence === summarySequence && siteGeneration() === generation
    try {
      const result = await useMaintenanceApi(isCurrent).getLedgerSummary(currentSite)
      if (isCurrent()) summary.value = result
    } catch (error) {
      if (!isCurrent()) return
      summaryError.value = error instanceof RequestError ? error.message : '暂时无法加载厂区汇总'
    } finally {
      if (isCurrent()) summaryLoading.value = false
    }
  }

  function restoreSite() {
    if (site.value || accessBlocked.value) return
    const remembered = rememberSite()
    if (remembered && availableSites.value.includes(remembered)) void selectSite(remembered)
    else if (availableSites.value.length === 1) void selectSite(availableSites.value[0])
  }

  /** 先撤下当前厂区内容，再请求实时身份；连接中断后允许继续校验。 */
  async function validateAccess(reload: () => Promise<void>, replacePending = false) {
    const generation = session.generation()
    if (!replacePending && accessChecking.value && validationGeneration === generation) return
    validationGeneration = generation
    rememberSite('')
    resetSite()
    accessBlocked.value = true
    accessChecking.value = true
    accessError.value = ''
    try {
      await reload()
      if (session.generation() === generation) accessBlocked.value = false
    } catch (error) {
      if (session.generation() !== generation) return
      if (error instanceof RequestError && error.status === 403) session.clear()
      else accessError.value = error instanceof RequestError ? error.message : '暂时无法核对厂区权限'
    } finally {
      if (session.generation() === generation) accessChecking.value = false
    }
  }

  function refreshAccess() {
    return validateAccess(() => session.restore(true))
  }

  async function signIn(username: string, password: string) {
    const user = await session.signIn(username, password)
    resetSite()
    accessBlocked.value = false
    accessChecking.value = false
    accessError.value = ''
    return user
  }

  async function signOut() {
    try {
      await session.signOut()
    } catch (error) {
      if (error instanceof RequestError && error.status === 403) throw error
      if (summaryLoading.value && site.value) void retrySummary()
      if (accessChecking.value) {
        accessChecking.value = false
        accessError.value = '厂区权限核对尚未完成，请重试'
      }
      throw error
    }
  }

  function expireSiteIfCurrent(generation: number) {
    if (siteGeneration() !== generation) return
    rememberSite('')
    session.expireIfCurrent(session.generation())
  }

  return { ...session, signIn, signOut, site, availableSites, summary, summaryLoading, summaryError,
    accessChecking, accessError, selectSite, retrySummary, restoreSite, refreshAccess, siteGeneration, expireSiteIfCurrent }
})
