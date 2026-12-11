import { z } from 'zod'
import { isBusinessDate } from '@/common/time/business-date'

const date = z.string().refine(isBusinessDate, '应为有效的 YYYY-MM-DD 日期').nullable()
const progress = z.number().int().min(0).max(100)
const dateChange = z.object({ from: date, to: date })
export const stageChanges = z.strictObject({
  planDate: date.optional(), startDate: date.optional(), completeDate: date.optional(), progress: progress.optional(),
})
export const proposalChanges = z.object({
  planDate: dateChange.optional(), startDate: dateChange.optional(), completeDate: dateChange.optional(),
  progress: z.object({ from: progress, to: progress }).optional(),
})
export const proposalStatuses = ['pending', 'applied', 'rejected', 'expired', 'invalidated'] as const
export const proposalResult = z.object({ id: z.string(), updated: z.literal(true) })
export const writeProposalView = z.object({
  id: z.string().optional(),
  status: z.enum([...proposalStatuses, 'no_change']),
  moldId: z.string(), moldCode: z.string(), stageCode: z.string(), stageName: z.string(), moldUrl: z.string().optional(),
  expiresAt: z.string().optional(), confirmationUrl: z.string().optional(), changes: proposalChanges.optional(),
  currentValues: stageChanges.optional(), result: proposalResult.optional(), reason: z.string().optional(),
})
export type StageChanges = z.infer<typeof stageChanges>
export type WriteProposalView = z.infer<typeof writeProposalView>
