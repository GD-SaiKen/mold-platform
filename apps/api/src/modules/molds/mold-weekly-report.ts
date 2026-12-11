import ExcelJS from 'exceljs'
import { addDays, daysBetween } from '@/common/time/calendar-days'
import { businessDate } from '@/common/time/business-date'
import { dateString } from '@/common/time/date-field'
import { moldSummary, stageDelayed } from './mold-projection'
import type { MoldRecord } from './persistence/molds.repository'

export async function createWeeklyReport(molds: MoldRecord[], today: string) {
  const begin = addDays(today, -7)
  const inWindow = (value: string) => value >= begin && value <= today
  const activity: (string | number)[][] = []
  const delays: { days: number; row: (string | number)[] }[] = []
  const groups = new Map(['模设计', '模编程', '模钳工'].map((role) => [role, { comparable: 0, onTime: 0 }]))
  let completed = 0
  let newDelays = 0
  let updates = 0
  for (const mold of molds) {
    for (const stage of mold.stages) {
      const plan = dateString(stage.planDate)
      const done = dateString(stage.completeDate)
      const assignment = mold.assignments.find((item) => item.role === stage.role)
      const prefix = [mold.code, mold.species, stage.code + ' ' + stage.name, stage.role,
        assignment?.user?.displayName ?? assignment?.displayName ?? '']
      if (done && inWindow(done)) {
        completed++
        activity.push(['完成', ...prefix, plan ?? '', done, plan ? daysBetween(plan, done) : ''])
      }
      if (plan && mold.status === '在制' && stageDelayed(stage, today)) {
        const days = daysBetween(plan, today)
        delays.push({ days, row: [...prefix, plan, days, stage.progress] })
        if (inWindow(plan)) {
          newDelays++
          activity.push(['新延期', ...prefix, plan, '', days])
        }
      }
      if (stage.reportedAt && stage.updatedByName && inWindow(businessDate(stage.reportedAt))) updates++
      const group = groups.get(stage.role)
      if (group && plan && done) {
        group.comparable++
        if (done <= plan) group.onTime++
      }
    }
  }
  const workbook = new ExcelJS.Workbook()
  const overview = workbook.addWorksheet('总览')
  const average = molds.length ? molds.reduce((sum, item) => sum + moldSummary(item, today).progress, 0) / molds.length : 0
  overview.addRows([
    ['项目', '数值'], ['统计截止日', today], ['周报起始日', begin], ['模具总数', molds.length],
    ...['在制', '已完工', '已交付'].map((status) => [status, molds.filter((mold) => mold.status === status).length]),
    ['整体平均进度', average.toFixed(1) + '%'], ['当前延期工序数', delays.length],
    ['本周完成工序数', completed], ['本周新增延期', newDelays], ['本周有填报的工序', updates],
  ])
  workbook.addWorksheet('上周动态').addRows([
    ['类型', '模具编码', '机种', '工序', '岗位', '负责人', '计划日期', '实际完成', '提前/延后天数'], ...activity,
  ])
  workbook.addWorksheet('延期明细').addRows([
    ['模具编码', '机种', '工序', '岗位', '负责人', '计划日期', '逾期天数', '进度%'],
    ...delays.sort((a, b) => b.days - a.days).map(({ row }) => row),
  ])
  workbook.addWorksheet('分组达成率').addRows([
    ['岗位', '可按期判定的完成工序', '按期完成', '按期完成率'],
    ...[...groups].map(([role, { comparable, onTime }]) =>
      [role, comparable, onTime, comparable ? (100 * onTime / comparable).toFixed(1) + '%' : '—']),
  ])
  for (const sheet of workbook.worksheets) {
    sheet.views = [{ state: 'frozen', ySplit: 1 }]
    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }
    sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF002FA7' } }
    sheet.columns.forEach((column) => { column.width = 23 })
  }
  return Buffer.from(await workbook.xlsx.writeBuffer())
}
