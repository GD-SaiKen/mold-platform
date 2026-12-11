import { BadRequestException, Injectable } from '@nestjs/common'
import { businessDate } from '@/common/time/business-date'
import { addDays } from '@/common/time/calendar-days'
import { RepairReportsRepository } from './persistence/repair-reports.repository'
import { bucketKey, compareRepairHistory, firstRepairs, repairMetrics, type Granularity } from './repair-metrics'
import { deriveRepairStatus, isRepairOpen, repairStatuses } from './repair-status'

type Range = { from?: string; to?: string }

function inRange(date: string | null, { from, to }: Range) {
  return (!from || !!date && date >= from) && (!to || !!date && date <= to)
}

function validateRange({ from, to }: Range) {
  if (from && to && from > to) throw new BadRequestException('开始日期不得晚于结束日期')
}

@Injectable()
export class RepairReportsService {
  constructor(private readonly repository: RepairReportsRepository) {}

  async stats(range: Range, today = businessDate(new Date())) {
    validateRange(range)
    const rows = await this.repository.activeOrders()
    const selected = rows.filter((row) => inRange(row.openDate, range))
    const first = firstRepairs(rows)
    const month = today.slice(0, 7)
    const trend = new Map(Array.from({ length: 14 }, (_, index) => [addDays(today, index - 13), 0]))
    const byStatus = new Map<string, number>(repairStatuses.map((status) => [status, 0]))
    const byType = new Map<string, number>()
    const allStatus = new Map(byStatus)
    const allTypes = new Map<string, number>()
    const allTrend = new Map(trend)
    for (const row of rows) {
      const status = deriveRepairStatus(row)
      const type = row.abnormalType || '待补'
      allStatus.set(status, allStatus.get(status)! + 1)
      allTypes.set(type, (allTypes.get(type) ?? 0) + 1)
      if (row.openDate && allTrend.has(row.openDate)) allTrend.set(row.openDate, allTrend.get(row.openDate)! + 1)
      if (!inRange(row.openDate, range)) continue
      byStatus.set(status, byStatus.get(status)! + 1)
      byType.set(type, (byType.get(type) ?? 0) + 1)
      if (row.openDate && trend.has(row.openDate)) trend.set(row.openDate, trend.get(row.openDate)! + 1)
    }
    const monthGroups = Map.groupBy(rows, (row) => row.openDate?.slice(0, 7))
    const monthStart = new Date(month + '-01T00:00:00Z')
    const byMonth = Array.from({ length: 6 }, (_, index) => {
      const monthDate = new Date(monthStart)
      monthDate.setUTCMonth(monthStart.getUTCMonth() + index - 5)
      const key = monthDate.toISOString().slice(0, 7)
      return { month: key, ...repairMetrics(monthGroups.get(key) ?? [], first, today) }
    })
    const people = Map.groupBy(selected, (row) => row.repairerId ? 'id:' + row.repairerId : 'name:' + row.repairerName)
    const byRepairer = [...people].map(([id, orders]) => ({
      id, name: orders[0].repairerName || '未派单', ...repairMetrics(orders, first, today),
    })).sort((left, right) => right.orders - left.orders || left.name.localeCompare(right.name, 'zh-CN'))
    return {
      today, total: rows.length, periodOrders: selected.length, metrics: repairMetrics(selected, first, today),
      byStatus: Object.fromEntries(byStatus), byType: Object.fromEntries(byType), trend: Object.fromEntries(trend),
      closedThisMonth: rows.filter((row) => row.result === 'OK' && row.confirmDate?.startsWith(month)).length,
      byRepairer, byMonth,
      allDistribution: {
        byStatus: Object.fromEntries(allStatus), byType: Object.fromEntries(allTypes), trend: Object.fromEntries(allTrend),
      },
    }
  }

  async summary(range: Range & { granularity?: Granularity }, today = businessDate(new Date())) {
    validateRange(range)
    const { granularity = 'month' } = range
    const all = await this.repository.activeOrders()
    const first = firstRepairs(all)
    const selected = all.filter((row) => row.openDate && inRange(row.openDate, range))
    const groups = Map.groupBy(selected, (row) => bucketKey(row.openDate!, granularity))
    return {
      granularity, today, totals: repairMetrics(selected, first, today),
      buckets: [...groups].sort(([left], [right]) => right.localeCompare(left))
        .map(([key, orders]) => ({ key, ...repairMetrics(orders, first, today) })),
    }
  }

  async molds(query: { q?: string; open?: boolean; page: number; pageSize: number }) {
    const groups = Map.groupBy(await this.repository.activeOrders(), (row) => row.moldNo)
    const keyword = query.q?.trim().toLowerCase()
    const rows = [...groups].map(([moldNo, orders]) => {
      const sorted = orders.sort((left, right) =>
        (right.openDate ?? '').localeCompare(left.openDate ?? '') || compareRepairHistory(right, left))
      const last = sorted[0]
      return {
        id: moldNo, moldNo, partNo: sorted.find((row) => row.partNo)?.partNo ?? '',
        partName: sorted.find((row) => row.partName)?.partName ?? '',
        count: orders.length, open: orders.filter(isRepairOpen).length, ng: orders.filter((row) => row.result === 'NG').length,
        latestId: last.id, latestNo: last.no, latestDate: last.openDate, latestStatus: deriveRepairStatus(last),
        repairers: [...new Set(orders.flatMap((row) => row.repairerName ? [row.repairerName] : []))],
      }
    }).filter((item) => (!query.open || item.open > 0) &&
      (!keyword || [item.moldNo, item.partNo, item.partName].some((value) => value.toLowerCase().includes(keyword))))
      .sort((left, right) => right.open - left.open || (right.latestDate ?? '').localeCompare(left.latestDate ?? '') ||
        left.moldNo.localeCompare(right.moldNo))
    const start = (query.page - 1) * query.pageSize
    return { list: rows.slice(start, start + query.pageSize), total: rows.length, page: query.page, pageSize: query.pageSize }
  }
}
