/**
 * @file 维护单据查询仓储
 * @description 按授权范围读取工单当页、命中总数、详情和台账轻量汇总
 * @author Codex
 * @date 2026-12-16
 */
import type { MaintenanceRow } from '@/modules/maintenance/maintenance-snapshot'

import { Injectable } from '@nestjs/common'
import { Prisma } from '@/generated/prisma/client'
import { effectiveSiteSql, orderPayloadSql } from '@/modules/maintenance/domain/order-projection'

const ORDER_SOURCE = Prisma.sql`(SELECT id, position, deleted_at, version, ${effectiveSiteSql} AS effective_site,
  ${orderPayloadSql} AS payload FROM maintenance_orders) orders`

export type MaintenanceFilters = Partial<Record<
  'scope' | 'status' | 'type' | 'repairer' | 'moldNo' | 'q' | 'from' | 'to' | 'dept' | 'mine' | 'accept' | 'pri' | 'missing' | 'judge',
  string
>>
export type MaintenancePageQuery = MaintenanceFilters & { limit: number; offset: number }
export type MaintenanceQueryScope = { site: string; today: string; reporter: string; ownDepartment?: string }
export type MaintenanceTodoScope = MaintenanceQueryScope & {
  dept: string
  canClaim: boolean
  canConfirm: boolean
  canReport: boolean
  canPlan: boolean
  personnelId?: string
}
type Count = { total: bigint }
type TodoGroup = 'claim' | 'fill' | 'confirm' | 'accept' | 'mine' | 'plan'
const STATS_FIELDS = [
  'id', 'site', 'no', 'moldNo', 'partNo', 'partName', 'abnormalType', 'priority', 'dept', 'repairer',
  'openDate', 'reqDate', 'urgentDate', 'firstReplyDate', 'replyDate', 'arriveDate', 'trialDate',
  'confirmDate', 'result', 'acceptResult', 'urgeCount',
]

const STATUS = Prisma.sql`CASE
  WHEN result = 'OK' THEN '已结案'
  WHEN result = 'NG' THEN '待返修'
  WHEN confirmed <> '' THEN '待判定'
  WHEN trial <> '' THEN '待确认'
  WHEN arrived <> '' THEN '待试模'
  WHEN promise <> '' OR first_reply <> '' THEN '维修中'
  WHEN repairer <> '' THEN '已接单'
  ELSE '待接单' END`
const SORT = Prisma.sql`
  (status = '已结案'), CASE priority WHEN '特急' THEN 0 WHEN '普通' THEN 1 ELSE 2 END,
  CASE WHEN priority = '特急' THEN urgency END ASC NULLS LAST,
  CASE WHEN priority <> '特急' OR urgency IS NULL THEN opened END DESC, position`
const SITE = Prisma.sql`effective_site`

/** JS trim 的空白集合，历史录入包含全角空格和换行。 */
const BLANK_CHARS = ' \t\r\n\v\f\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff'

function scoped(site: string) {
  return Prisma.sql`deleted_at IS NULL AND ${SITE} = ${site}`
}

/** 加天数只用于原表 SLA；空日期保留为 null。 */
function businessDate(field: Prisma.Sql) {
  return Prisma.sql`CASE WHEN ${field} ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'
    AND left(${field}, 4) <> '0000'
    THEN (left(${field}, 7) || '-01')::date + (right(${field}, 2)::int - 1) END`
}

function addDays(field: Prisma.Sql, days: number) {
  return Prisma.sql`to_char((${businessDate(field)}) + ${days}::int, 'YYYY-MM-DD')`
}

function blank(value: Prisma.Sql) {
  return Prisma.sql`btrim(${value}, ${BLANK_CHARS}) = ''`
}

/** 仅在部门或搜索条件需要时解析同名人员的原始承接部门。 */
function ledgerSource(scope: MaintenanceQueryScope, includeDepartment: boolean) {
  const department = includeDepartment ? Prisma.sql`CASE WHEN repairer = '' THEN '' ELSE
    COALESCE(first_account.dept, '待补') END` : Prisma.sql`''`
  const firstAccount = includeDepartment ? Prisma.sql`LEFT JOIN (
    SELECT DISTINCT ON (payload->>'name') payload->>'name' AS name, NULLIF(payload->>'dept', '') AS dept
    FROM maintenance_accounts ORDER BY payload->>'name', position
  ) first_account ON first_account.name = core.repairer` : Prisma.empty
  return Prisma.sql`(
    SELECT core.*, ${STATUS} AS status, ${department} AS repair_dept
    FROM (
       SELECT id, position, payload || jsonb_build_object('version', version) AS payload,
        COALESCE(payload->>'no', '') AS no,
        COALESCE(payload->>'moldNo', '') AS mold_no,
        COALESCE(payload->>'partNo', '') AS part_no,
        COALESCE(payload->>'partName', '') AS part_name,
        COALESCE(payload->>'priority', '') AS priority,
        COALESCE(payload->>'repairer', '') AS repairer,
        COALESCE(payload->>'dept', '') AS dept,
        COALESCE(payload->>'openDate', '') AS opened,
        COALESCE(payload->>'reqDate', '') AS requested,
        COALESCE(payload->>'firstReplyDate', '') AS first_reply,
        COALESCE(payload->>'replyDate', '') AS promise,
        COALESCE(payload->>'arriveDate', '') AS arrived,
        COALESCE(payload->>'trialDate', '') AS trial,
        COALESCE(payload->>'confirmDate', '') AS confirmed,
        COALESCE(payload->>'acceptResult', '') AS accepted,
        COALESCE(payload->>'result', '') AS result,
        COALESCE(NULLIF(payload->>'reqDate', ''), NULLIF(payload->>'urgentDate', '')) AS urgency
      FROM ${ORDER_SOURCE} WHERE ${scoped(scope.site)}
    ) core ${firstAccount}
  ) ledger`
}

/** 原表各个判定的「否」和跳票条件，业务日与展示数据一致。 */
function judgeFilter(judge: string | undefined, today: string) {
  if (!judge) return undefined
  const jump = Prisma.sql`promise <> '' AND (
    (first_reply = '' AND arrived = '' AND promise < ${today}) OR
    (first_reply <> '' AND first_reply < promise))`
  const n = Prisma.sql`(first_reply = '' AND arrived <> '') OR
    (first_reply <> '' AND COALESCE(NULLIF(arrived, ''), ${today}) > first_reply)`
  const t = Prisma.sql`requested <> '' AND COALESCE(NULLIF(arrived, ''), ${today}) > requested`
  const u = Prisma.sql`arrived <> '' AND COALESCE(NULLIF(trial, ''), ${today}) > ${addDays(Prisma.sql`arrived`, 2)}`
  const v = Prisma.sql`trial <> '' AND COALESCE(NULLIF(confirmed, ''), ${today}) > ${addDays(Prisma.sql`trial`, 1)}`
  const filters: Record<string, Prisma.Sql> = { jump, n_no: n, t_no: t, u_no: u, v_no: v }
  return judge === 'bad'
    ? Prisma.sql`(${Prisma.join(Object.values(filters).map((entry) => Prisma.sql`(${entry})`), ' OR ')})`
    : Object.hasOwn(filters, judge) ? Prisma.sql`(${filters[judge]})` : undefined
}

/** 计数、分页和导出复用同一命中条件，分页后只映射展示字段。 */
function ledgerFilter(scope: MaintenanceQueryScope, filters: MaintenanceFilters) {
  const where: Prisma.Sql[] = []
  const ownDepartment = scope.ownDepartment
  if (filters.status) where.push(Prisma.sql`status IN (${Prisma.join(filters.status.split(','))})`)
  if (filters.type) where.push(Prisma.sql`COALESCE(NULLIF(payload->>'abnormalType', ''), '待补') = ${filters.type}`)
  if (filters.repairer) where.push(Prisma.sql`COALESCE(NULLIF(repairer, ''), '未派单') = ${filters.repairer}`)
  if (filters.moldNo) where.push(Prisma.sql`COALESCE(NULLIF(mold_no, ''), no) = ${filters.moldNo}`)
  if (filters.dept) where.push(Prisma.sql`(dept = ${filters.dept} OR repair_dept = ${filters.dept})`)
  if (ownDepartment !== undefined) {
    where.push(ownDepartment ? Prisma.sql`(dept = ${ownDepartment} OR repair_dept = ${ownDepartment})` : Prisma.sql`FALSE`)
  }
  if (filters.mine === '1') where.push(Prisma.sql`payload->>'reporter' = ${scope.reporter}`)
  if (filters.accept === '1') where.push(Prisma.sql`accepted = '' AND status IN ('已结案', '待返修')`)
  if (filters.from) where.push(Prisma.sql`opened <> '' AND opened >= ${filters.from}`)
  if (filters.to) where.push(Prisma.sql`opened <> '' AND opened <= ${filters.to}`)
  if (filters.pri) where.push(Prisma.sql`COALESCE(NULLIF(priority, ''), '普通') = ${filters.pri}`)
  const keyword = filters.q?.trim()
  if (keyword) where.push(Prisma.sql`strpos(lower(concat(no, ' ', mold_no, ' ', part_no, ' ', part_name, ' ',
    payload->>'defect', ' ', payload->>'remark', ' ', repairer, ' ', payload->>'reporter', ' ',
    payload->>'confirmer', ' ', dept, ' ', repair_dept)), lower(${keyword})) > 0`)
  const no = blank(Prisma.sql`no`), mold = blank(Prisma.sql`mold_no`)
  const partNo = blank(Prisma.sql`part_no`), partName = blank(Prisma.sql`part_name`)
  if (filters.missing === 'no') where.push(no)
  if (filters.missing === 'mold') where.push(mold)
  if (filters.missing === 'part') where.push(Prisma.sql`(${partNo} AND ${partName})`)
  if (filters.missing === 'any') where.push(Prisma.sql`(${no} OR ${mold} OR ${partNo} OR ${partName})`)
  const judge = judgeFilter(filters.judge, scope.today)
  if (judge) where.push(judge)
  if (filters.scope === 'open') where.push(Prisma.sql`status NOT IN ('已结案', '待返修')`)
  if (filters.scope === 'overdue') where.push(Prisma.sql`status <> '已结案' AND (
    (first_reply = '' AND promise = '' AND ${addDays(Prisma.sql`opened`, 2)} < ${scope.today}) OR
    (status <> '待返修' AND requested <> '' AND requested < ${scope.today}))`)
  return Prisma.sql`${ledgerSource(scope, Boolean(filters.dept || ownDepartment || keyword))}
    ${where.length ? Prisma.sql`WHERE ${Prisma.join(where, ' AND ')}` : Prisma.empty}`
}

/** 待办归属按身份和状态计算，明细与角标共享分组条件。 */
function todoAssignments(scope: MaintenanceTodoScope, filters: MaintenanceFilters = {}) {
  const closed = Prisma.sql`status IN ('已结案', '待返修')`
  const reporter = Prisma.sql`COALESCE(payload->>'reporter', '')`
  const confirmer = Prisma.sql`COALESCE(payload->>'confirmer', '')`
  const mine = scope.personnelId ? Prisma.sql`payload->>'reporterId' = ${scope.personnelId}` : Prisma.sql`${reporter} = ${scope.reporter}`
  const assigned = scope.personnelId ? Prisma.sql`payload->>'repairerId' = ${scope.personnelId}` : Prisma.sql`repairer = ${scope.reporter}`
  const confirming = scope.personnelId
    ? Prisma.sql`COALESCE(payload->>'confirmerId', '') IN ('', ${scope.personnelId})`
    : Prisma.sql`${confirmer} IN ('', ${scope.reporter})`
  return Prisma.sql`
    FROM ${scope.personnelId ? Prisma.sql`(SELECT * FROM ${ledgerFilter(scope, filters)}) eligible` : ledgerSource(scope, false)}
    CROSS JOIN LATERAL (VALUES
      ('claim', ${scope.canClaim} AND status = '待接单'),
      ('fill', ${assigned} AND status IN ('已接单', '维修中', '待返修')),
      ('confirm', ${scope.canConfirm} AND status IN ('待试模', '待确认', '待判定')
         AND ${confirming}),
      ('accept', ${scope.canReport} AND ${closed} AND accepted = ''
         AND (${mine} OR (${scope.personnelId ? Prisma.sql`COALESCE(payload->>'reporterId', '') = ''` : Prisma.sql`${reporter} = ''`} AND dept <> '' AND dept = ${scope.dept}))
        AND ${addDays(Prisma.sql`confirmed`, 30)} >= ${scope.today}),
      ('mine', NOT (${closed}) AND (${mine} OR ${assigned}) AND requested <> '' AND requested < ${scope.today}),
      ('plan', ${scope.canPlan} AND NOT (${closed}) AND requested = '')
    ) groups(name, matches)
    WHERE groups.matches`
}

@Injectable()
export class MaintenanceQueryRepository {
  /** V2按可靠身份计算待办；SQL去重后分页，不受legacy每组100条限制。 */
  async workTodos(tx: Prisma.TransactionClient, scope: MaintenanceTodoScope, query: MaintenancePageQuery) {
    const source = todoAssignments(scope, query)
    const [{ total }] = await tx.$queryRaw<Count[]>`SELECT count(DISTINCT payload->>'id') AS total ${source}`
    const rows = await tx.$queryRaw<{ payload: MaintenanceRow }[]>`
      SELECT payload FROM (SELECT DISTINCT ON (payload->>'id') payload - 'log' AS payload, position,
        status, priority, urgency, opened
        ${source} ORDER BY payload->>'id', position) unique_orders
      ORDER BY ${SORT} LIMIT ${query.limit} OFFSET ${query.offset}`
    return { total: Number(total), repairs: rows.map(row => row.payload) }
  }

  async page(tx: Prisma.TransactionClient, scope: MaintenanceQueryScope, query: MaintenancePageQuery) {
    const source = ledgerFilter(scope, query)
    const [{ total }] = await tx.$queryRaw<Count[]>`SELECT count(*) AS total FROM ${source}`
    const repairs = BigInt(query.offset) >= total ? [] : await tx.$queryRaw<{ payload: MaintenanceRow }[]>`
      SELECT payload - 'log' AS payload FROM ${source} ORDER BY ${SORT}
      LIMIT ${query.limit} OFFSET ${query.offset}`
    return { total: Number(total), repairs: repairs.map(({ payload }) => payload) }
  }

  async moldGroups(tx: Prisma.TransactionClient, scope: MaintenanceQueryScope, query: MaintenancePageQuery) {
    const source = Prisma.sql`(SELECT COALESCE(NULLIF(mold_no, ''), no) AS mold_key, position
      FROM ${ledgerFilter(scope, query)}) keyed`
    const [{ total }] = await tx.$queryRaw<Count[]>`SELECT count(DISTINCT mold_key) AS total FROM ${source} WHERE mold_key <> ''`
    const rows = await tx.$queryRaw<{ moldKey: string; orderCount: bigint }[]>`
      SELECT mold_key AS "moldKey", count(*) AS "orderCount" FROM ${source} WHERE mold_key <> ''
      GROUP BY mold_key ORDER BY min(position), mold_key LIMIT ${query.limit} OFFSET ${query.offset}`
    return { total: Number(total), list: rows.map(row => ({ ...row, orderCount: Number(row.orderCount) })) }
  }

  async exportLedger(tx: Prisma.TransactionClient, scope: MaintenanceQueryScope, filters: MaintenanceFilters,
    order: 'opened' | 'ledger' = 'opened') {
    const sort = order === 'ledger' ? SORT : Prisma.sql`opened DESC, ${SORT}`
    const rows = await tx.$queryRaw<{ payload: MaintenanceRow }[]>`
      SELECT payload - 'log' AS payload FROM ${ledgerFilter(scope, filters)} ORDER BY ${sort}`
    return rows.map(({ payload }) => payload)
  }

  /** 同名记录沿用原表的来源顺序，只读取本次展示需要的承接部门。 */
  repairDepartments(tx: Prisma.TransactionClient, names: string[]) {
    if (!names.length) return Promise.resolve([])
    return tx.$queryRaw<{ name: string; dept: string | null }[]>`
      SELECT DISTINCT ON (payload->>'name') payload->>'name' AS name, payload->>'dept' AS dept
      FROM maintenance_accounts WHERE payload->>'name' IN (${Prisma.join(names)})
      ORDER BY payload->>'name', position`
  }

  async detail(tx: Prisma.TransactionClient, site: string, id: string) {
    const [row] = await tx.$queryRaw<{ payload: MaintenanceRow }[]>`
      SELECT payload || jsonb_build_object('version', version) AS payload FROM ${ORDER_SOURCE} WHERE id = ${id} AND ${scoped(site)}`
    return row?.payload
  }

  /** 工作台指标保留全历史首修归集，仅传输本厂区使用的字段。 */
  async statsRows(tx: Prisma.TransactionClient, site: string) {
    const rows = await tx.$queryRaw<{ payload: MaintenanceRow }[]>`
      SELECT (SELECT jsonb_object_agg(key, value) FROM jsonb_each(payload)
        WHERE key IN (${Prisma.join(STATS_FIELDS)})) AS payload
      FROM ${ORDER_SOURCE} WHERE ${scoped(site)} ORDER BY position`
    return rows.map(({ payload }) => payload)
  }

  async todo(tx: Prisma.TransactionClient, scope: MaintenanceTodoScope, countsOnly: boolean) {
    const counts = { claim: 0, fill: 0, confirm: 0, accept: 0, mine: 0, plan: 0 }
    const source = todoAssignments(scope)
    if (countsOnly) {
      const rows = await tx.$queryRaw<{ name: TodoGroup; total: bigint }[]>`
        SELECT groups.name, count(*) AS total ${source} GROUP BY groups.name`
      for (const { name, total } of rows) counts[name] = Number(total)
      return { counts }
    }
    const rows = await tx.$queryRaw<{ name: TodoGroup; total: bigint; payload: MaintenanceRow }[]>`
      SELECT name, total, payload FROM (
        SELECT groups.name, count(*) OVER (PARTITION BY groups.name) AS total, payload - 'log' AS payload,
          row_number() OVER (PARTITION BY groups.name ORDER BY
            CASE WHEN groups.name <> 'accept' THEN COALESCE(${scope.today}::date - (${businessDate(Prisma.sql`opened`)}), 0) END DESC,
            position) AS rank
        ${source}
      ) ranked WHERE rank <= 100 ORDER BY name, rank`
    const groups: Record<TodoGroup, MaintenanceRow[]> = {
      claim: [], fill: [], confirm: [], accept: [], mine: [], plan: [],
    }
    for (const { name, total, payload } of rows) {
      counts[name] = Number(total)
      groups[name].push(payload)
    }
    return { counts, groups }
  }

  async ledgerSummary(tx: Prisma.TransactionClient, site: string, limit: number) {
    const [counts] = await tx.$queryRaw<{ orders: bigint; missing: bigint }[]>`
      SELECT count(*) FILTER (WHERE NULLIF(payload->>'openDate', '') IS NOT NULL) AS orders,
        count(*) FILTER (WHERE ${blank(Prisma.sql`COALESCE(payload->>'moldNo', '')`)}) AS missing
      FROM ${ORDER_SOURCE} WHERE ${scoped(site)}`
    const buckets = await tx.$queryRaw<{ key: string; orders: bigint }[]>`
      SELECT left(payload->>'openDate', 7) AS key, count(*) AS orders
      FROM ${ORDER_SOURCE} WHERE ${scoped(site)} AND NULLIF(payload->>'openDate', '') IS NOT NULL
      GROUP BY key ORDER BY key DESC LIMIT ${limit}`
    return {
      buckets: buckets.map(({ key, orders }) => ({ key, orders: Number(orders) })),
      totals: { orders: Number(counts.orders) },
      missingMoldCount: Number(counts.missing),
    }
  }
}
