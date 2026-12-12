import { download, request, type Page } from '@/utils/request'
import type { ListQuery } from '@/components/crud/list-query'

export const moldRoles = ['开发', '模设计', '模编程', '模钳工']
export const moldStatuses = ['在制', '已完工', '已交付', '封存', '报废']
export type StageField = 'planDate' | 'startDate' | 'completeDate' | 'progress'

export interface MoldStage {
  id: string
  code: string
  name: string
  role: string
  planDate: string | null
  startDate: string | null
  completeDate: string | null
  progress: number
  version: number
  delayed: boolean
  updatedBy: string | null
  reportedAt: string | null
  writableFields: StageField[]
  invalidPlan?: boolean
  legacyDates?: Record<string, string>
}

export interface MoldAssignment {
  role: string
  userId: string | null
  displayName: string
}

export interface MoldSummary {
  id: string
  code: string
  species: string
  category: string
  partNo: string
  productName: string
  status: string
  version: number
  assignments: MoldAssignment[]
  progress: number
  delayedCount: number
  doneCount: number
}

export interface MoldDetail extends MoldSummary {
  material: string
  remark: string
  stages: MoldStage[]
  products?: string[]
}

export type StagePatch = { version: number } & Partial<Pick<MoldStage, StageField>>
type Draft = { species: string; category?: string; partNo?: string; material?: string; productName?: string; remark?: string;
  assignments?: { role: string; userId: string | null }[] }

const molds = '/molds'
const moldUrl = (id: string) => molds + '/' + encodeURIComponent(id)

export function listMolds(query: ListQuery & { q?: string; status?: string; mine?: boolean }) {
  return request<Page<MoldSummary>>({
    url: molds, params: { ...query, q: query.q || undefined, status: query.status || undefined },
  })
}

export function getMold(id: string) {
  return request<MoldDetail>({ url: moldUrl(id) })
}

export function createMold(input: Draft & { code: string }) {
  return request<MoldDetail>({ url: molds, method: 'POST', data: input })
}

export function updateMold(id: string, input: Draft & { version: number; status?: string }) {
  return request<{ id: string; updated: true }>({ url: moldUrl(id), method: 'PATCH', data: input })
}

export function deleteMold(id: string, version: number) {
  return request<{ id: string; deleted: true }>({ url: moldUrl(id), method: 'DELETE', data: { version } })
}

export function updateStage(id: string, stageCode: string, patch: StagePatch) {
  return request<{ id: string; updated: true }>({
    url: moldUrl(id) + '/stages/' + encodeURIComponent(stageCode), method: 'PATCH', data: patch,
  })
}

export type AchievementDimension = 'month' | 'person' | 'personMonth' | 'stage'
export interface AchievementFilter { year: number; month?: number }
export interface AchievementCounts {
  planned: number
  onTime: number
  late: number
  unfinished: number
  overdue: number
  rate: number | null
  completionRate: number | null
}
interface AchievementReport {
  total: AchievementCounts
  quality: { missingPlan: number; invalidPlan: number; completedWithoutPlan: number }
  month: (AchievementCounts & { month: string })[]
  person: (AchievementCounts & { personKey: string; person: string })[]
  personMonth: (AchievementCounts & { personKey: string; person: string; month: string })[]
  stage: (AchievementCounts & { stage: string; stageName: string })[]
}

export function getAchievement(params: AchievementFilter) {
  return request<AchievementReport>({ url: molds + '/achievement', params })
}

export function downloadAchievement(filter: AchievementFilter, dimension: AchievementDimension) {
  return download({ url: molds + '/achievement/export', params: { ...filter, dimension } })
}

export function downloadWeeklyReport() {
  return download({ url: molds + '/weekly-report' })
}
