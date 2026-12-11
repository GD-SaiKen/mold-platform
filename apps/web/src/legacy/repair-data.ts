import {
  abnormalTypes, repairDates, repairStatuses,
  type Granularity, type Rate, type RepairDetail, type RepairField, type RepairMetrics, type RepairMold, type RepairSla,
  type RepairPatch, type RepairStats, type RepairSummary, type RepairSummaryReport,
} from '@/api/repairs'
import { accountId, type DisplayUser, read, readPages, userOptions, write } from './client'
import { businessToday } from './presentation'
import type { Page } from '@/utils/request'

type BoardRepair = RepairSummary & Pick<RepairDetail, 'repairerId' | 'reporterId' | 'confirmerId' |
  'defect' | 'writableFields' | 'canClaim'> & { sla: RepairSla & { replyDays: number | null } }
const displayAccounts = { reporterId: 'reporter', confirmerId: 'confirmer', repairerId: 'repairer' } as const
const accountFields = { reporter: 'reporterId', confirmer: 'confirmerId', repairer: 'repairerId' } as const
const resource = (id: string) => '/repairs/' + encodeURIComponent(id)

export async function metadata() {
  const people = await userOptions()
  return { people, abnormalTypes, statuses: repairStatuses, team: people.filter((person) => person.repairTeam)
    .map((person) => person.displayName) }
}

function displayRepair<T extends BoardRepair>(item: T, user: DisplayUser) {
  const { repairerName: repairer, reporterName: reporter, confirmerName: confirmer } = item
  const myRole = user.admin ? '管理员' : user.repairLeader ? '模房主管' : item.repairerId === user.id ? '维修人'
    : item.confirmerId === user.id ? '确认人' : item.reporterId === user.id ? '报修人' : user.repairTeam ? '维修组' : '查看'
  return {
    ...item, repairer, reporter, confirmer, myRole,
    sla: { ...item.sla, cycleDays: item.sla.replyDays },
    perms: item.writableFields.map((field) => displayAccounts[field as keyof typeof displayAccounts] ?? field),
  }
}

export async function list(user: DisplayUser, query: { q?: string; status?: string; type?: string; repairer?: string;
  moldNo?: string; scope?: string; limit: number; offset?: number }) {
  const { limit, offset = 0, q, status, type, repairer, moldNo, scope } = query
  const { list, total } = await read<Page<BoardRepair>>('/repairs', {
    page: Math.floor(offset / limit) + 1, pageSize: limit, q: q || undefined, statuses: status || undefined,
    abnormalType: type || undefined, repairerName: repairer || undefined, moldNo, scope,
  })
  return { repairs: list.map((item) => displayRepair(item, user)), total }
}

const logLabels: Record<string, string> = {
  partNo: '品号', partName: '品名', abnormalType: '异常分类', priority: '优先级', defect: '问题描述',
  openDate: '开单日期', reporter: '报修人', repairer: '维修人', confirmer: '确认人', reqDate: '企划要求完成日期',
  firstReplyDate: '模房首次回复日期', replyDate: '模房承诺完成日期', arriveDate: '模具到车间日期',
  trialDate: '实际试模日期', confirmDate: '试模确认日期', result: '试模结论', cause: '责任划分',
  action: '处理方式', remark: '备注',
}
const logActions: Record<string, string> = { create: '开单', claim: '接单', rework: '返修', delete: '删除' }

type RepairLogEntry = { at: string; by: string; action: string; field?: string; label?: string; from?: unknown; to?: unknown }

export async function getRepair(id: string, user: DisplayUser) {
  const [{ history, ...item }, people] = await Promise.all([
    read<BoardRepair & RepairDetail>(resource(id)), userOptions(),
  ])
  const nameOf = new Map(people.map(({ id, displayName }) => [id, displayName]))
  const log = history.slice(0, 20).reverse().flatMap<RepairLogEntry>(({ at, actorName: by, action, changes }) => {
    const entry = { at, by, action: logActions[action] ?? '' }
    if (entry.action) return [entry]
    return Object.entries(changes).flatMap(([key, value]) => {
      if (!value || typeof value !== 'object' || !('from' in value) || !('to' in value)) return []
      const account = displayAccounts[key as keyof typeof displayAccounts]
      const field = account ?? key
      const display = (value: unknown) => account && typeof value === 'string' ? nameOf.get(value) ?? value : value
      return [{ ...entry, field, label: logLabels[field] ?? field, from: display(value.from), to: display(value.to) }]
    })
  })
  return { repair: displayRepair(item, user), log }
}

type DisplayRepair = Awaited<ReturnType<typeof getRepair>>['repair']

type RepairDraft = Pick<RepairDetail, 'partNo' | 'partName' | 'abnormalType' | 'priority' | 'defect' | 'remark'> &
  { reqDate: string; repairer: string }

export async function createRepair({ reqDate, repairer, ...draft }: RepairDraft, user: DisplayUser) {
  const options = repairer ? (await userOptions()).filter((person) => person.repairTeam) : []
  const item = await write<BoardRepair>('POST', '/repairs/unidentified', {
    ...draft, reqDate: reqDate || null, repairerId: accountId(options, repairer),
  })
  return displayRepair(item, user)
}

const nullableFields = new Set<string>([...repairDates, 'result'])

export async function saveRepair(item: DisplayRepair, fields: Record<string, string>) {
  const patch: RepairPatch = { version: item.version }
  const people = Object.keys(fields).some((key) => key in accountFields) ? await userOptions() : []
  for (const [key, value] of Object.entries(fields)) {
    if (!item.perms.some((field) => key === field) || value === (item[key as keyof DisplayRepair] ?? '')) continue
    const accountField = accountFields[key as keyof typeof accountFields]
    if (accountField) {
      const options = accountField === 'repairerId' ? people.filter((person) => person.repairTeam) : people
      patch[accountField] = accountId(options, value)
    } else {
      patch[key as RepairField] = !value && nullableFields.has(key) ? null : value
    }
  }
  const changes = Object.keys(patch).length - 1
  if (changes) await write('PATCH', resource(item.id), patch)
  return changes
}

export function claim(item: DisplayRepair) {
  return write('POST', resource(item.id) + '/claim', { version: item.version })
}

export async function moldHistory(q: string, open: boolean) {
  const { list, total } = await readPages<RepairMold>('/repair-molds', { q, open }, 2)
  return { total, molds: list.map((item) => ({
    ...item, orders: item.count, lastOpen: item.latestDate, lastStatus: item.latestStatus,
  })) }
}

const rounding = (value: number | null) => value !== null ? Math.round(value * 10) / 10 : null
function percent({ numerator, denominator, rate }: Rate) {
  return { num: numerator, den: denominator, rate: rate !== null ? rounding(rate * 100) : null }
}

function displayMetrics(item: RepairMetrics) {
  return {
    ...item, plan: percent(item.plan), firstPass: percent(item.firstPass), promise: percent(item.promise),
    reply: { ...percent(item.reply), medianDays: rounding(item.medianReplyDays) },
    okRate: percent(item.ok).rate, avgCycleDays: rounding(item.averageReplyDays),
  }
}

function dateOffset(date: Date, days: number) {
  const result = new Date(date)
  result.setUTCDate(result.getUTCDate() + days)
  return result
}

function bucketLabel(key: string, granularity: Granularity) {
  if (granularity === 'year') return key + ' 年'
  if (granularity !== 'week') return key
  const [year, week] = key.split('-W')
  const january4 = new Date(year + '-01-04T00:00:00Z')
  const monday = dateOffset(january4, (Number(week) - 1) * 7 - (january4.getUTCDay() + 6) % 7)
  const monthDay = (day: Date) => day.toISOString().slice(5, 10).replace('-', '/')
  return year + ' W' + week + '（' + monthDay(monday) + '-' + monthDay(dateOffset(monday, 6)) + '）'
}

type DashboardStats = RepairStats & {
  byMonth: (RepairMetrics & { month: string })[]
  allDistribution: Pick<RepairStats, 'byStatus' | 'byType' | 'trend'>
}

export async function dashboard(period: 'month' | '30d' | 'year' | 'all', granularity: Granularity, limit: number) {
  const today = businessToday()
  const from = period === 'month' ? today.slice(0, 7) + '-01' : period === 'year' ? today.slice(0, 4) + '-01-01'
    : period === '30d' ? dateOffset(new Date(today), -29).toISOString().slice(0, 10) : undefined
  const [stats, summary] = await Promise.all([
    read<DashboardStats>('/repairs/stats', { from }),
    read<RepairSummaryReport>('/repairs/summary', { granularity }),
  ])
  return {
    stats: {
      ...stats, ...stats.allDistribution, from, metrics: displayMetrics(stats.metrics),
      byRepairer: stats.byRepairer.map((item) => ({ name: item.name, ...displayMetrics(item) })),
      byMonth: stats.byMonth.map((item) => ({ month: item.month, ...displayMetrics(item) })),
    },
    summary: { bucketCount: summary.buckets.length, totals: displayMetrics(summary.totals),
      buckets: summary.buckets.slice(0, limit).map((item) => ({ label: bucketLabel(item.key, granularity), ...displayMetrics(item) })) },
  }
}
