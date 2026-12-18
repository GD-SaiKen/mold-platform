/**
 * @file 维护台账查询状态
 * @description 由地址栏恢复筛选、页码和详情，列表与导出复用筛选条件
 * @author Codex
 * @date 2026-12-17
 */
import type { LedgerFilters, OrderDetail } from '@/api/maintenance-ledger'
import type { CrudQuery } from '@/components/crud/list-query'
import type { Page } from '@/utils/request'

import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { useRoute, useRouter, type LocationQueryRaw } from 'vue-router'

import { useMaintenanceLedgerApi } from '@/api/maintenance-ledger'
import { useMaintenanceWorkApi } from '@/api/maintenance-work'
import { createListQuery } from '@/components/crud/list-query'
import { useMaintenanceSession } from '@/stores/maintenance-session'
import { RequestError } from '@/utils/request'
import { saveFile } from '@/utils/save-file'

const filterKeys = [
  'mine', 'month', 'missing', 'scope', 'status', 'type', 'q', 'dept', 'repairer', 'moldNo',
  'pri', 'judge', 'from', 'to', 'accept', 'moldKey',
] as const

function ledgerFilters(query: CrudQuery): LedgerFilters {
  const filters: LedgerFilters = {}
  for (const key of filterKeys) {
    if (key === 'month' || key === 'moldKey') continue
    const value = query[key]
    if (typeof value === 'string' && value.trim()) filters[key] = value.trim()
  }
  const month = String(query.month ?? '')
  if (/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    const last = new Date(0)
    last.setUTCFullYear(Number(month.slice(0, 4)), Number(month.slice(5)), 0)
    const firstDay = month + '-01'
    const lastDay = month + '-' + last.getUTCDate()
    if (!filters.from || filters.from < firstDay) filters.from = firstDay
    if (!filters.to || filters.to > lastDay) filters.to = lastDay
  }
  return filters
}

export function useLedger() {
  const session = useMaintenanceSession()
  const route = useRoute()
  const router = useRouter()
  const api = useMaintenanceLedgerApi()
  const work = useMaintenanceWorkApi()
  const query = computed<CrudQuery>(previous => {
    const filters = Object.fromEntries(filterKeys.map(key => {
      const value = route.query[key]
      return [key, typeof value === 'string' ? value : '']
    }))
    const rawPage = route.query.page
    const parsed = typeof rawPage === 'string' && /^\d+$/.test(rawPage) ? Number(rawPage) : 1
    const page = Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 100_000 ? parsed : 1
    if (previous?.page === page && filterKeys.every(key => previous[key] === filters[key])) return previous
    return { ...createListQuery(filters), page }
  })
  const id = computed(() => typeof route.query.id === 'string' ? route.query.id : '')
  const detail = shallowRef<OrderDetail>()
  const detailLoading = ref(false)
  const detailError = ref('')
  const exporting = ref(false)
  const exportError = ref('')
  let detailVersion = 0
  let exportVersion = 0

  function currentSite() {
    const linkedSite = route.query.site
    return typeof linkedSite === 'string' && linkedSite && linkedSite !== session.site ? null : session.site
  }

  function load(current: CrudQuery): Promise<Page<{ id: string }>> {
    const site = currentSite()
    if (!site) throw new RequestError('', undefined, true)
    const kind = route.name === 'maintenance-todos' ? 'todos' : route.name === 'maintenance-plans' ? 'plans'
      : route.name === 'maintenance-molds' ? 'molds' : undefined
    const request = { ...ledgerFilters(current), site, page: current.page, pageSize: current.pageSize }
    if (kind === 'molds') {
      const key = route.query.moldKey
      return typeof key === 'string' ? work.moldHistory(key, request) : work.moldGroups(request)
    }
    return kind ? work.listWork(kind, request) : api.listOrders(request)
  }

  function changeQuery(current: CrudQuery) {
    const next: LocationQueryRaw = { ...route.query, page: current.page > 1 ? current.page : undefined }
    for (const key of filterKeys) next[key] = String(current[key] ?? '').trim() || undefined
    void router.replace({ query: next })
  }

  function detailLocation(orderId: string) {
    return { query: { ...route.query, id: orderId, site: session.site ?? undefined } }
  }

  function closeDetail() {
    void router.replace({ query: { ...route.query, id: undefined } })
  }

  async function loadDetail() {
    const current = ++detailVersion
    const orderId = id.value
    const site = currentSite()
    detail.value = undefined
    detailError.value = ''
    detailLoading.value = Boolean(site && orderId)
    if (!site || !orderId) return
    try {
      const result = await api.getOrder(orderId, site)
      if (current === detailVersion) detail.value = result
    } catch (error) {
      if (current === detailVersion && !(error instanceof RequestError && error.stale)) {
        detailError.value = error instanceof RequestError ? error.message : '暂时无法加载工单详情'
      }
    } finally {
      if (current === detailVersion) detailLoading.value = false
    }
  }

  async function exportCsv() {
    const site = currentSite()
    if (exporting.value || !site) return
    const current = ++exportVersion
    exporting.value = true
    exportError.value = ''
    try {
      const filters = ledgerFilters(query.value)
      if (route.name === 'maintenance-molds' && typeof route.query.moldKey === 'string') {
        filters.moldNo = route.query.moldKey
      }
      const file = await api.exportOrders(site, filters)
      if (current === exportVersion) saveFile(file, site + '修模台账.csv')
    } catch (error) {
      if (current === exportVersion && !(error instanceof RequestError && error.stale)) {
        exportError.value = error instanceof RequestError ? error.message : '暂时无法导出工单'
      }
    } finally {
      if (current === exportVersion) exporting.value = false
    }
  }

  watch(id, loadDetail, { immediate: true, flush: 'sync' })
  watch(query, () => {
    exportVersion++
    exporting.value = false
    exportError.value = ''
  }, { flush: 'sync' })
  onScopeDispose(() => {
    detailVersion++
    exportVersion++
  })

  return { query, load, changeQuery, id, detail, detailLoading, detailError, detailLocation, closeDetail, loadDetail,
    exportCsv, exporting, exportError }
}
