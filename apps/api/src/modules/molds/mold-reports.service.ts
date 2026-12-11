import { Injectable } from '@nestjs/common'
import { businessDate } from '@/common/time/business-date'
import { dateString } from '@/common/time/date-field'
import { calculateAchievement, type AchievementFilter } from './mold-achievement'
import { createWeeklyReport } from './mold-weekly-report'
import { MoldReportsRepository } from './persistence/mold-reports.repository'

export const achievementDimensions = ['month', 'person', 'personMonth', 'stage'] as const
export type AchievementDimension = typeof achievementDimensions[number]

function csvCell(value: string | number | null) {
  const raw = String(value ?? '')
  const safe = typeof value === 'string' && /^[\s]*[=+@-]|^[\r\n\t]/.test(raw) ? "'" + raw : raw
  return '"' + safe.replaceAll('"', '""') + '"'
}

@Injectable()
export class MoldReportsService {
  constructor(private readonly repository: MoldReportsRepository) {}

  async achievement(filter: Partial<AchievementFilter>, today = businessDate(new Date())) {
    const molds = await this.repository.snapshot()
    const entries = molds.flatMap((mold) => {
      const person = mold.assignments.find((item) => item.role === '模钳工')
      return mold.stages.map((stage) => ({
        code: stage.code, person: person?.user?.displayName || person?.displayName || '未分配',
        personId: person?.userId, planned: dateString(stage.planDate), completed: dateString(stage.completeDate),
        invalidPlan: !!(stage.legacyDateInfo && typeof stage.legacyDateInfo === 'object' && 'planDate' in stage.legacyDateInfo),
      }))
    })
    return calculateAchievement(entries, { year: filter.year ?? Number(today.slice(0, 4)), month: filter.month }, today)
  }

  async csv(filter: Partial<AchievementFilter>, dimension: AchievementDimension) {
    const report = await this.achievement(filter)
    const rows = report[dimension].map((row) => [
      'month' in row ? row.month : null, 'person' in row ? row.person : null,
      'stage' in row ? row.stage + ' ' + row.stageName : null,
      row.planned, row.onTime, row.late, row.unfinished, row.overdue, row.rate, row.completionRate,
    ])
    return Buffer.from('\uFEFF' + [
      ['月份', '人员', '工序', '计划数', '按期', '超期完成', '未完成', '逾期', '达成率', '完成率'],
      ...rows,
    ].map((row) => row.map(csvCell).join(',')).join('\r\n'), 'utf8')
  }

  async weekly(today = businessDate(new Date())) {
    return createWeeklyReport(await this.repository.snapshot(), today)
  }
}
