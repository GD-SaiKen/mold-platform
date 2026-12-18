/** 在线写、快照与回填共享的无损结构化投影。 */
import { maintenanceSites } from '../maintenance-identity.service'
import { Prisma } from '@/generated/prisma/client'
import type { MaintenanceRow } from '@/modules/maintenance/maintenance-snapshot'

export const projectionFields = ['site', 'no', 'moldNo', 'openDate', 'reqDate', 'firstReplyDate', 'replyDate',
  'arriveDate', 'trialDate', 'confirmDate', 'acceptDate', 'urgentDate', 'result', 'reporterId', 'repairerId', 'confirmerId'] as const
export const projectionDates = ['openDate', 'reqDate', 'firstReplyDate', 'replyDate', 'arriveDate', 'trialDate', 'confirmDate', 'acceptDate', 'urgentDate'] as const
export type OrderProjection = Record<typeof projectionFields[number], string | null>
export const blankCharacters = ' \t\r\n\v\f\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff'
export function projectOrder(row: MaintenanceRow): OrderProjection {
  return Object.fromEntries(projectionFields.map(field => [field,
    (typeof row[field] === 'string' ? row[field].trim() : '') || (field === 'site' ? '注塑' : null),
  ])) as OrderProjection
}
export type ProjectionAccount = { id: string; payload: unknown }
export function projectionAnomalies(row: MaintenanceRow, accounts: ProjectionAccount[] = []) {
  const anomalies: { id: string; field: string; raw: unknown }[] = projectionDates.filter(field => {
    const raw = row[field]
    if (raw === '' || raw === null || raw === undefined) return false
    return typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw) || raw.startsWith('0000')
      || Number.isNaN(Date.parse(raw)) || new Date(raw).toISOString().slice(0, 10) !== raw
  }).map(field => ({ id: row.id, field, raw: row[field] }))
  if (row.result !== '' && row.result !== null && row.result !== undefined
    && (!['OK', 'NG'].includes(String(row.result)) || !row.trialDate)) anomalies.push({ id: row.id, field: 'result', raw: row.result })
  for (const field of ['reporterId', 'repairerId', 'confirmerId'] as const) {
    const raw = row[field]
    if (raw === '' || raw === null || raw === undefined) continue
    const account = accounts.find(item => item.id === raw)
    if (!account || !maintenanceSites(account.payload as Record<string, unknown>).includes(projectOrder(row).site ?? '注塑')) anomalies.push({ id: row.id, field, raw })
  }
  return anomalies
}
const columns = ['site', 'no', 'mold_no', 'open_date', 'req_date', 'first_reply_date', 'reply_date',
  'arrive_date', 'trial_date', 'confirm_date', 'accept_date', 'urgent_date', 'result', 'reporter_id', 'repairer_id', 'confirmer_id']
/** 已验证记录仅覆盖原本存在的字段及厂区，避免改变历史快照的字段形状。 */
export const orderPayloadSql = Prisma.sql`payload || CASE WHEN backfilled_at IS NULL THEN '{}'::jsonb ELSE
  (SELECT COALESCE(jsonb_object_agg(key, value), '{}'::jsonb) FROM jsonb_each(jsonb_build_object(
    ${Prisma.join(projectionFields.flatMap((field, i) => [Prisma.sql`${field}::text`, Prisma.sql`COALESCE(${Prisma.raw(columns[i])}, '')`]))}
  )) WHERE payload ? key OR key = 'site') END || jsonb_build_object('version', version)`
export const effectiveSiteSql = Prisma.sql`COALESCE(NULLIF(btrim(CASE WHEN backfilled_at IS NULL THEN payload->>'site' ELSE site END, ${blankCharacters}), ''), '注塑')`
export const effectiveNoSql = Prisma.sql`NULLIF(btrim(CASE WHEN backfilled_at IS NULL THEN payload->>'no' ELSE no END, ${blankCharacters}), '')`
export function projectedRow(stored: { payload: unknown; version: number; backfilledAt: Date | null } & Partial<OrderProjection>): MaintenanceRow {
  const row: MaintenanceRow = { ...stored.payload as MaintenanceRow, version: stored.version }
  if (stored.backfilledAt) for (const field of projectionFields) {
    if (field === 'site' || Object.hasOwn(row, field)) row[field] = stored[field] ?? ''
  }
  return row
}
