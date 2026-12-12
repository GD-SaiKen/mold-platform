import { dateString } from '@/common/time/date-field'
import type { CurrentUserVo } from '@/modules/auth/vo/current-user.vo'
import type { MoldRecord } from './persistence/molds.repository'
import { moldRoles } from './stage-definitions'
import { writableStageFields } from './stage-permissions'
import type { MoldDetailVo, MoldSummaryVo } from './vo/molds.vo'

export function stageDelayed(stage: Pick<MoldRecord['stages'][number], 'planDate' | 'completeDate' | 'progress'>, today: string) {
  const plan = dateString(stage.planDate)
  return plan !== null && plan < today && !stage.completeDate && stage.progress < 100
}

export function moldSummary(mold: MoldRecord, today: string): MoldSummaryVo {
  const active = mold.stages.filter((stage) =>
    stage.planDate || stage.startDate || stage.completeDate || stage.progress > 0 || stage.legacyDateInfo,
  )
  const progress = active.length ? Math.round(active.reduce((sum, stage) => sum + stage.progress, 0) / active.length) : 0
  return {
    id: mold.id, code: mold.code, species: mold.species, category: mold.category, partNo: mold.partNo,
    productName: mold.productName, status: mold.status, version: mold.version, progress,
    doneCount: mold.stages.filter((stage) => stage.completeDate).length,
    delayedCount: mold.stages.filter((stage) => stageDelayed(stage, today)).length,
    assignments: moldRoles.map((role) => {
      const assignment = mold.assignments.find((item) => item.role === role)
      return { role, userId: assignment?.userId ?? null, displayName: assignment?.user?.displayName ?? assignment?.displayName ?? '' }
    }),
  }
}

export function moldDetail(mold: MoldRecord, current: CurrentUserVo, today: string): MoldDetailVo {
  return {
    ...moldSummary(mold, today), material: mold.material, remark: mold.remark,
    products: Array.isArray(mold.products) ? mold.products.filter((product): product is string => typeof product === 'string') : [],
    stages: mold.stages.map((stage) => ({
      id: stage.id, code: stage.code, name: stage.name, role: stage.role, progress: stage.progress,
      version: stage.version, planDate: dateString(stage.planDate), startDate: dateString(stage.startDate),
      completeDate: dateString(stage.completeDate), delayed: stageDelayed(stage, today),
      updatedBy: stage.updatedByName, reportedAt: stage.reportedAt?.toISOString() ?? null,
      invalidPlan: !stage.planDate && !!(stage.legacyDateInfo && typeof stage.legacyDateInfo === 'object' && 'planDate' in stage.legacyDateInfo),
      legacyDates: stage.legacyDateInfo && typeof stage.legacyDateInfo === 'object' && !Array.isArray(stage.legacyDateInfo)
        ? Object.fromEntries(Object.entries(stage.legacyDateInfo).filter((entry): entry is [string, string] => typeof entry[1] === 'string'))
        : undefined,
      writableFields: writableStageFields(current.permissions, stage),
    })),
  }
}
