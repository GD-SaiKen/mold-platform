import type { Prisma } from '@/generated/prisma/client'
import { expect, it, vi } from 'vitest'

import { collectLegacyReplacementBackup } from './legacy-replacement'

it('collects the replacement backup without overlapping transaction queries', async () => {
  let active = false
  const query = <T>(value: T) => vi.fn(async () => {
    if (active) throw new Error('transaction query overlap')
    active = true
    await new Promise((resolve) => setTimeout(resolve, 0))
    active = false
    return value
  })
  const tx = {
    user: { findMany: query([]) },
    mold: { findMany: query([]) },
    moldAssignment: { findMany: query([]) },
    moldStage: { findMany: query([]) },
    repairOrder: { findMany: query([]) },
    repairMonthlySequence: { findMany: query([]) },
    auditLog: { findMany: query([]) },
    mcpIdentity: { findMany: query([]) },
    agentWriteProposal: { findMany: query([]) },
    agentMoldWatch: { findMany: query([]) },
    agentNotification: { findMany: query([]) },
    moldStageCompletionEvent: { findMany: query([]) },
    session: { count: query(0) },
    legacyImportBatch: { count: query(0) },
    legacyIdMap: { count: query(0) },
    legacyAnomaly: { count: query(0) },
  } as unknown as Prisma.TransactionClient

  await expect(collectLegacyReplacementBackup(tx)).resolves.toMatchObject({
    counts: { users: 0, sessions: 0, molds: 0 },
  })
})
