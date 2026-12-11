import { dateString } from '@/common/time/date-field'
import type { Prisma } from '@/generated/prisma/client'
import { calculateAchievement } from '@/modules/molds/mold-achievement'
import { firstRepairs, repairMetrics } from '@/modules/repairs/repair-metrics'
import { isRepairOpen } from '@/modules/repairs/repair-status'
import type { ImportData } from './legacy-mapping'

type BusinessData = Pick<ImportData, 'users' | 'molds' | 'assignments' | 'stages' | 'repairs' | 'audit' | 'anomalies' | 'mappings'>

export function reconcileLegacy(data: BusinessData, asOf: string) {
  const people = new Map(data.users.map((user) => [user.id, user.displayName]))
  const owners = new Map(data.assignments.filter(({ role }) => role === '模钳工')
    .map((item) => [item.moldId, item]))
  const achievement = calculateAchievement(data.stages.map((stage) => {
    const owner = owners.get(stage.moldId)
    return {
      code: stage.code, person: owner?.userId ? people.get(owner.userId) ?? owner.displayName ?? '' : owner?.displayName ?? '',
      personId: owner?.userId, planned: dateString(stage.planDate as Date | null ?? null),
      completed: dateString(stage.completeDate as Date | null ?? null),
      invalidPlan: !!(stage.legacyDateInfo && typeof stage.legacyDateInfo === 'object' && 'planDate' in stage.legacyDateInfo),
    }
  }), { year: Number(asOf.slice(0, 4)) }, asOf)
  const repairRows = data.repairs.map((item, index) => ({
    id: item.id!, moldNo: item.moldNo, result: item.result ?? null, sourceOrder: item.sourceOrder ?? null,
    orderSequence: item.orderSequence === undefined ? BigInt(index + 1) : BigInt(item.orderSequence),
    openDate: dateString(item.openDate as Date | null ?? null), reqDate: dateString(item.reqDate as Date | null ?? null),
    firstReplyDate: dateString(item.firstReplyDate as Date | null ?? null), replyDate: dateString(item.replyDate as Date | null ?? null),
    arriveDate: dateString(item.arriveDate as Date | null ?? null), trialDate: dateString(item.trialDate as Date | null ?? null),
    confirmDate: dateString(item.confirmDate as Date | null ?? null),
    repairerId: item.repairerId ?? null, repairerName: item.repairerName ?? '',
  }))
  const groups = Map.groupBy(repairRows, (item) => item.moldNo)
  const authorization = {
    admins: data.users.filter((user) => user.admin).length,
    moldCreators: data.users.filter((user) => user.canCreateMolds).length,
    supervisors: data.users.filter((user) => Array.isArray(user.supervisorRoles) && user.supervisorRoles.length).length,
    fieldGrants: data.users.filter((user) => user.fieldGrants && Object.keys(user.fieldGrants).length).length,
    repairTeam: data.users.filter((user) => user.repairTeam).length,
    repairLeaders: data.users.filter((user) => user.repairLeader).length,
    assignedUsers: data.assignments.filter((row) => row.userId).length,
    repairReporters: data.repairs.filter((row) => row.reporterId).length,
    repairAssignees: data.repairs.filter((row) => row.repairerId).length,
    repairConfirmers: data.repairs.filter((row) => row.confirmerId).length,
  }
  return {
    counts: {
      users: data.users.length, molds: data.molds.length, assignments: data.assignments.length, stages: data.stages.length,
      repairs: data.repairs.length, logs: data.audit.length, mappings: data.mappings.length, anomalies: data.anomalies.length,
    },
    authorization,
    molds: { achievement: achievement.total, quality: achievement.quality,
      delayed: data.stages.filter((item) => {
        const plan = dateString(item.planDate as Date | null ?? null)
        return plan && plan < asOf && !item.completeDate && (item.progress ?? 0) < 100
      }).length },
    repairs: {
      ...repairMetrics(repairRows, firstRepairs(repairRows), asOf), moldCount: groups.size,
      openMoldCount: [...groups.values()].filter((orders) => orders.some(isRepairOpen)).length,
      linked: data.repairs.filter((item) => item.originalId).length,
    },
  }
}

export async function readImportedData(tx: Prisma.TransactionClient, digest: string): Promise<BusinessData> {
  const users = await tx.user.findMany()
  const molds = await tx.mold.findMany()
  const assignments = await tx.moldAssignment.findMany()
  const stages = await tx.moldStage.findMany()
  const repairs = await tx.repairOrder.findMany()
  const audit = await tx.auditLog.findMany()
  const anomalies = await tx.legacyAnomaly.findMany({ where: { digest } })
  const mappings = await tx.legacyIdMap.findMany({ where: { digest } })
  return {
    users: users.map(({ fieldGrants, ...row }) => ({ ...row, fieldGrants: fieldGrants ?? {} })),
    molds: molds.map(({ products, ...row }) => ({ ...row, products: products ?? undefined })), assignments,
    stages: stages.map(({ legacyDateInfo, ...row }) => ({ ...row, legacyDateInfo: legacyDateInfo ?? undefined })),
    repairs, audit: audit.map(({ changes, ...row }) => ({ ...row, changes: changes ?? {} })),
    anomalies: anomalies.map(({ raw, ...row }) => ({ ...row, raw: raw ?? '' })), mappings,
  }
}
