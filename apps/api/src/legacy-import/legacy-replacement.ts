import type { Prisma } from '@/generated/prisma/client'

type SanitizedUser = Omit<Awaited<ReturnType<Prisma.TransactionClient['user']['findMany']>>[number], 'passwordHash' | 'legacySalt'>

export interface LegacyReplacementBackup {
  capturedAt: string
  counts: Record<string, number>
  users: SanitizedUser[]
  molds: Awaited<ReturnType<Prisma.TransactionClient['mold']['findMany']>>
  moldAssignments: Awaited<ReturnType<Prisma.TransactionClient['moldAssignment']['findMany']>>
  moldStages: Awaited<ReturnType<Prisma.TransactionClient['moldStage']['findMany']>>
  repairOrders: Awaited<ReturnType<Prisma.TransactionClient['repairOrder']['findMany']>>
  repairMonthlySequences: Awaited<ReturnType<Prisma.TransactionClient['repairMonthlySequence']['findMany']>>
  auditLogs: Awaited<ReturnType<Prisma.TransactionClient['auditLog']['findMany']>>
  mcpIdentities: Awaited<ReturnType<Prisma.TransactionClient['mcpIdentity']['findMany']>>
  agentWriteProposals: Awaited<ReturnType<Prisma.TransactionClient['agentWriteProposal']['findMany']>>
  agentMoldWatches: Awaited<ReturnType<Prisma.TransactionClient['agentMoldWatch']['findMany']>>
  agentNotifications: Awaited<ReturnType<Prisma.TransactionClient['agentNotification']['findMany']>>
  moldStageCompletionEvents: Awaited<ReturnType<Prisma.TransactionClient['moldStageCompletionEvent']['findMany']>>
}

export async function collectLegacyReplacementBackup(
  tx: Prisma.TransactionClient,
): Promise<LegacyReplacementBackup> {
  const storedUsers = await tx.user.findMany({ orderBy: { id: 'asc' } })
  const molds = await tx.mold.findMany({ orderBy: { id: 'asc' } })
  const moldAssignments = await tx.moldAssignment.findMany({ orderBy: [{ moldId: 'asc' }, { role: 'asc' }] })
  const moldStages = await tx.moldStage.findMany({ orderBy: { id: 'asc' } })
  const repairOrders = await tx.repairOrder.findMany({ orderBy: { id: 'asc' } })
  const repairMonthlySequences = await tx.repairMonthlySequence.findMany({ orderBy: { month: 'asc' } })
  const auditLogs = await tx.auditLog.findMany({ orderBy: { id: 'asc' } })
  const mcpIdentities = await tx.mcpIdentity.findMany({ orderBy: { id: 'asc' } })
  const agentWriteProposals = await tx.agentWriteProposal.findMany({ orderBy: { id: 'asc' } })
  const agentMoldWatches = await tx.agentMoldWatch.findMany({ orderBy: { id: 'asc' } })
  const agentNotifications = await tx.agentNotification.findMany({ orderBy: { id: 'asc' } })
  const moldStageCompletionEvents = await tx.moldStageCompletionEvent.findMany({ orderBy: { id: 'asc' } })
  const sessions = await tx.session.count()
  const legacyImportBatches = await tx.legacyImportBatch.count()
  const legacyIdMaps = await tx.legacyIdMap.count()
  const legacyAnomalies = await tx.legacyAnomaly.count()
  const users = storedUsers.map(({ passwordHash: _passwordHash, legacySalt: _legacySalt, ...user }) => user)

  return {
    capturedAt: new Date().toISOString(),
    counts: {
      users: users.length,
      sessions,
      molds: molds.length,
      moldAssignments: moldAssignments.length,
      moldStages: moldStages.length,
      repairOrders: repairOrders.length,
      repairMonthlySequences: repairMonthlySequences.length,
      auditLogs: auditLogs.length,
      mcpIdentities: mcpIdentities.length,
      agentWriteProposals: agentWriteProposals.length,
      agentMoldWatches: agentMoldWatches.length,
      agentNotifications: agentNotifications.length,
      moldStageCompletionEvents: moldStageCompletionEvents.length,
      legacyImportBatches,
      legacyIdMaps,
      legacyAnomalies,
    },
    users,
    molds,
    moldAssignments,
    moldStages,
    repairOrders,
    repairMonthlySequences,
    auditLogs,
    mcpIdentities,
    agentWriteProposals,
    agentMoldWatches,
    agentNotifications,
    moldStageCompletionEvents,
  }
}

export async function clearLegacyTarget(tx: Prisma.TransactionClient): Promise<Record<string, number>> {
  const counts: Record<string, number> = {}
  counts.agentNotifications = (await tx.agentNotification.deleteMany()).count
  counts.agentMoldWatches = (await tx.agentMoldWatch.deleteMany()).count
  counts.agentWriteProposals = (await tx.agentWriteProposal.deleteMany()).count
  counts.moldStageCompletionEvents = (await tx.moldStageCompletionEvent.deleteMany()).count
  counts.mcpIdentities = (await tx.mcpIdentity.deleteMany()).count
  counts.sessions = (await tx.session.deleteMany()).count
  counts.repairOriginalLinks = (await tx.repairOrder.updateMany({
    where: { originalId: { not: null } },
    data: { originalId: null },
  })).count
  counts.auditLogs = (await tx.auditLog.deleteMany()).count
  counts.repairOrders = (await tx.repairOrder.deleteMany()).count
  counts.repairMonthlySequences = (await tx.repairMonthlySequence.deleteMany()).count
  counts.moldAssignments = (await tx.moldAssignment.deleteMany()).count
  counts.moldStages = (await tx.moldStage.deleteMany()).count
  counts.molds = (await tx.mold.deleteMany()).count
  counts.users = (await tx.user.deleteMany()).count
  counts.legacyIdMaps = (await tx.legacyIdMap.deleteMany()).count
  counts.legacyAnomalies = (await tx.legacyAnomaly.deleteMany()).count
  counts.legacyImportBatches = (await tx.legacyImportBatch.deleteMany()).count
  return counts
}
