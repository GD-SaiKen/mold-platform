import { randomUUID } from 'node:crypto'
import { isBusinessDate } from '@/common/time/business-date'
import { dateValue } from '@/common/time/date-field'
import type { Prisma } from '@/generated/prisma/client'
import { moldRoles, moldStatuses, stageDefinitions, stageFields } from '@/modules/molds/stage-definitions'
import { deriveRepairStatus, repairDateFields, repairTextFields } from '@/modules/repairs/repair-status'
import { record, rows, type LegacyRow, type LegacySnapshot } from './legacy-snapshot'

export interface ImportIssue {
  entity: string
  sourceId: string
  field: string
  reason: string
}

const text = (value: unknown) => typeof value === 'string' ? value : ''
const timestamp = (value: unknown) => typeof value === 'string' && value && Number.isFinite(Date.parse(value)) ? new Date(value) : undefined
const has = (values: readonly string[], value: unknown): value is string => typeof value === 'string' && values.includes(value)
const permissionFlags = ['admin', 'canCreateMolds', 'repairTeam', 'repairLeader'] as const

export interface LegacyMappingOptions {
  replacementPasswordHashes?: ReadonlyMap<string, string>
}

export function mapLegacySnapshot(snapshot: LegacySnapshot, options: LegacyMappingOptions = {}) {
  const errors: ImportIssue[] = []
  const identityReview: ImportIssue[] = []
  const deltas: ImportIssue[] = []
  const anomalies: Omit<Prisma.LegacyAnomalyCreateManyInput, 'digest'>[] = []
  const mappings: Omit<Prisma.LegacyIdMapCreateManyInput, 'digest'>[] = []
  const users: Prisma.UserCreateManyInput[] = []
  const molds: Prisma.MoldCreateManyInput[] = []
  const assignments: Prisma.MoldAssignmentCreateManyInput[] = []
  const stages: Prisma.MoldStageCreateManyInput[] = []
  const repairs: Prisma.RepairOrderCreateManyInput[] = []
  const audit: Prisma.AuditLogCreateManyInput[] = []
  const indexes = new Map<string, Set<string>>()
  const accounts = new Map<string, string[]>()

  function unique(entity: string, sourceId: string, field: string, value: string) {
    const key = entity + ':' + field
    const seen = indexes.get(key) ?? new Set<string>()
    indexes.set(key, seen)
    if (!value.trim() || seen.has(value.trim())) {
      errors.push({ entity, sourceId, field, reason: value.trim() ? 'duplicate' : 'required' })
      return false
    }
    seen.add(value.trim())
    return true
  }

  function resolveName(entity: string, sourceId: string, field: string, raw: string) {
    if (!raw.trim()) return null
    const matches = accounts.get(raw.trim()) ?? []
    if (matches.length === 1) return matches[0]
    identityReview.push({ entity, sourceId, field, reason: matches.length ? 'ambiguous' : 'unmatched' })
    return null
  }

  function date(entity: string, sourceId: string, field: string, raw: LegacyRow[string]) {
    if (raw === null || raw === undefined || raw === '') return null
    if (typeof raw === 'string' && isBusinessDate(raw)) return dateValue(raw)
    anomalies.push({ entity, sourceId, field, raw })
    return null
  }

  function mapping(entity: string, sourceId: string, sourceOrder: number, targetId = sourceId) {
    mappings.push({ entity, sourceId, targetId, sourceOrder })
  }

  for (const [sourceOrder, row] of snapshot.users.entries()) {
    const id = text(row.id)
    const username = text(row.username)
    const displayName = text(row.name)
    const entity = 'user'
    if (!unique(entity, id || String(sourceOrder), 'id', id) || !unique(entity, id, 'username', username)) continue
    if (!displayName.trim()) errors.push({ entity, sourceId: id, field: 'name', reason: 'required' })
    const replacementPasswordHashes = options.replacementPasswordHashes
    const replacementPasswordHash = replacementPasswordHashes?.get(id)
    const passwordHash = replacementPasswordHashes ? replacementPasswordHash ?? '' : text(row.passwordHash)
    const legacySalt = replacementPasswordHashes ? null : text(row.salt)
    if (replacementPasswordHashes && !replacementPasswordHash) {
      errors.push({ entity, sourceId: id, field: 'credential', reason: 'missing-replacement-hash' })
    } else if (!replacementPasswordHashes && (!legacySalt || !/^[a-f0-9]{64}$/i.test(passwordHash))) {
      errors.push({ entity, sourceId: id, field: 'credential', reason: 'invalid-legacy-hash' })
    }
    for (const field of permissionFlags) if (row[field] !== undefined && typeof row[field] !== 'boolean') {
      errors.push({ entity, sourceId: id, field, reason: 'invalid-permission' })
    }
    const supervisorRoles = Array.isArray(row.supervisorRoles) && row.supervisorRoles.every((item) => has(moldRoles, item))
      ? row.supervisorRoles : []
    const fieldGrants = record(row.fieldGrants) && Object.entries(row.fieldGrants).every(([code, fields]) =>
      stageDefinitions.some((stage) => stage.code === code) && Array.isArray(fields) && fields.every((item) => has(stageFields, item)))
      ? row.fieldGrants as Record<string, string[]> : undefined
    if ((row.supervisorRoles !== undefined && (!Array.isArray(row.supervisorRoles) || supervisorRoles.length !== row.supervisorRoles.length)) ||
      (row.fieldGrants !== undefined && !fieldGrants)) {
      errors.push({ entity, sourceId: id, field: 'grants', reason: 'unverified-authorization' })
    }
    users.push({
      id, username, displayName, passwordHash, legacySalt, legacyRole: text(row.role) || null, legacyPosition: sourceOrder, mustChangePassword: replacementPasswordHashes ? false : row.mustChangePwd === true,
      roles: Array.isArray(row.roles) ? row.roles.filter((item): item is string => typeof item === 'string') : [text(row.role)].filter(Boolean),
      admin: row.admin === true, canCreateMolds: row.canCreateMolds === true,
      repairTeam: row.repairTeam === true, repairLeader: row.repairLeader === true,
      supervisorRoles, fieldGrants: fieldGrants ?? {}, employeeNo: text(row.empNo) || null,
      department: text(row.dept) || null, title: text(row.title) || null,
    })
    const key = displayName.trim()
    accounts.set(key, [...(accounts.get(key) ?? []), id])
    mapping(entity, id, sourceOrder)
  }

  for (const [sourceOrder, row] of snapshot.molds.entries()) {
    const id = text(row.id)
    const code = text(row.code)
    const entity = 'mold'
    if (!unique(entity, id || String(sourceOrder), 'id', id) || !unique(entity, id, 'code', code)) continue
    const status = text(row.status)
    if (!text(row.species).trim() || !has(moldStatuses, status)) {
      errors.push({ entity, sourceId: id, field: !text(row.species).trim() ? 'species' : 'status', reason: 'invalid-master-data' })
    }
    molds.push({
      id, code, species: text(row.species), category: text(row.category), partNo: text(row.partNo),
      material: text(row.material), productName: text(row.productName), remark: text(row.remark ?? row.customer), status, legacyPosition: sourceOrder,
      products: Array.isArray(row.products) ? row.products : undefined, customer: text(row.customer) || null,
      sourceSheet: text(row.sourceSheet) || null, createdAt: timestamp(row.createdAt), updatedAt: timestamp(row.updatedAt),
    })
    mapping(entity, id, sourceOrder)
    for (const role of moldRoles) {
      const name = record(row.assignments) ? text(row.assignments[role]) : ''
      if (name.trim()) assignments.push({ moldId: id, role, userId: resolveName(entity, id, role, name), displayName: name })
    }
    if (!rows(row.stages) || row.stages.length !== stageDefinitions.length ||
      new Set(row.stages.map((item) => item.code)).size !== stageDefinitions.length) {
      errors.push({ entity, sourceId: id, field: 'stages', reason: 'missing-or-duplicate-stages' })
      continue
    }
    for (const definition of stageDefinitions) {
      const stage = row.stages.find((item) => item.code === definition.code)
      const sourceId = id + '/' + definition.code
      if (!stage || stage.role !== definition.role || !Number.isInteger(stage.progress) || Number(stage.progress) < 0 || Number(stage.progress) > 100) {
        errors.push({ entity: 'moldStage', sourceId, field: 'stage', reason: 'invalid-stage-data' })
        continue
      }
      const targetId = randomUUID()
      const before = anomalies.length
      const planDate = date('moldStage', sourceId, 'planDate', stage.planDate)
      const startDate = date('moldStage', sourceId, 'startDate', stage.startDate)
      const completeDate = date('moldStage', sourceId, 'completeDate', stage.completeDate)
      const legacyDateInfo = Object.fromEntries(anomalies.slice(before).map(({ field, raw }) =>
        [field, typeof raw === 'string' ? raw : true]))
      const updatedByName = text(stage.updatedBy)
      stages.push({
        ...definition, id: targetId, moldId: id, planDate, startDate, completeDate, progress: Number(stage.progress),
        updatedByName: updatedByName || null, updateBy: resolveName('moldStage', sourceId, 'updatedBy', updatedByName),
        reportedAt: timestamp(stage.updatedAt), legacyDateInfo: Object.keys(legacyDateInfo).length ? legacyDateInfo : undefined,
      })
      mapping('moldStage', sourceId, definition.position - 1, targetId)
    }
  }

  for (const [sourceOrder, row] of snapshot.repairs.entries()) {
    const id = text(row.id)
    const no = text(row.no)
    const entity = 'repair'
    if (!unique(entity, id || String(sourceOrder), 'id', id) || !unique(entity, id, 'no', no)) continue
    const moldNo = text(row.moldNo)
    if (!moldNo.trim()) errors.push({ entity, sourceId: id, field: 'moldNo', reason: 'required' })
    const result = text(row.result) || null
    if (result && !['OK', 'NG'].includes(result)) errors.push({ entity, sourceId: id, field: 'result', reason: 'invalid-result' })
    const dates = Object.fromEntries(
      repairDateFields.map((field) => [field, date(entity, id, field, row[field])]),
    ) as Record<typeof repairDateFields[number], Date | null>
    const reporterName = text(row.reporter)
    const repairerName = text(row.repairer)
    const confirmerName = text(row.confirmer)
    const repair = {
      ...Object.fromEntries(repairTextFields.map((field) => [field, text(row[field])])),
      ...dates, id, no, moldNo, result, sourceOrder, source: text(row.source) || null,
      queueNo: row.queueNo === null || row.queueNo === undefined ? null : String(row.queueNo),
      reporterName, repairerName, confirmerName,
      reporterId: resolveName(entity, id, 'reporter', reporterName),
      repairerId: resolveName(entity, id, 'repairer', repairerName),
      confirmerId: resolveName(entity, id, 'confirmer', confirmerName),
      createdAt: timestamp(row.createdAt), updatedAt: timestamp(row.updatedAt),
      updateBy: resolveName(entity, id, 'updatedBy', text(row.updatedBy)),
      originalId: text(row.originalId) || null,
    }
    repairs.push(repair)
    mapping(entity, id, sourceOrder)
    if (row.status && deriveRepairStatus(repair) !== row.status) {
      deltas.push({ entity, sourceId: id, field: 'status', reason: 'derived-from-current-nodes' })
    }
    if (rows(row.log)) for (const [index, entry] of row.log.entries()) {
      const field = text(entry.field)
      const at = timestamp(entry.at)
      if (!field || !at) {
        deltas.push({ entity, sourceId: id, field: 'log/' + index, reason: 'unusable-log' })
        continue
      }
      const actorName = text(entry.by)
      const logId = randomUUID()
      audit.push({
        id: logId, entity, entityId: id, action: 'legacy', actorName, at,
        actorId: resolveName('audit', id + '/' + index, 'actor', actorName),
        changes: { [field]: { from: entry.from ?? null, to: entry.to ?? null } },
      })
      mapping('audit', id + '/' + index, index, logId)
    }
  }

  const repairsById = new Map(repairs.map((item) => [item.id, item]))
  const ancestors = new Set<string>()
  for (const repair of repairs) {
    if (!repair.originalId) continue
    const original = repairsById.get(repair.originalId)
    if (!original || original.moldNo !== repair.moldNo || original.result !== 'NG' || ancestors.has(repair.originalId)) {
      errors.push({ entity: 'repair', sourceId: repair.id!, field: 'originalId', reason: 'invalid-original-link' })
    }
    ancestors.add(repair.originalId)
    const visited = new Set([repair.id])
    let ancestor = original
    while (ancestor) {
      if (visited.has(ancestor.id)) {
        errors.push({ entity: 'repair', sourceId: repair.id!, field: 'originalId', reason: 'cyclic-original-link' })
        break
      }
      visited.add(ancestor.id)
      ancestor = repairsById.get(ancestor.originalId ?? undefined)
    }
  }
  return { users, molds, assignments, stages, repairs, audit, mappings, anomalies, identityReview, deltas, errors }
}

export type ImportData = ReturnType<typeof mapLegacySnapshot>

