import type { StageField } from '@/api/molds'
import type { ListQuery } from '@/components/crud/list-query'
import { request, type Page } from '@/utils/request'

export type WriteDecision = 'confirm' | 'reject'
export type ProposalStatus = 'pending' | 'applied' | 'rejected' | 'expired' | 'invalidated'
type ChangeValue = string | number | null
export interface WriteProposal {
  id: string
  status: ProposalStatus
  moldId: string
  moldCode: string
  stageCode: string
  stageName: string
  expiresAt: string
  changes: Partial<Record<StageField, { from: ChangeValue; to: ChangeValue }>>
  result?: { id: string; updated: true }
  reason?: string
}

export interface AgentNotification {
  id: string
  watchId: string
  moldId: string
  moldCode: string
  stageCode: string
  stageName: string
  message: string
  occurredAt: string
  createdAt: string
}

const proposalUrl = (id: string) => '/agent/write-proposals/' + encodeURIComponent(id)

export function getWriteProposal(id: string) {
  return request<WriteProposal>({ url: proposalUrl(id) })
}

export function decideWriteProposal(id: string, decision: WriteDecision) {
  return request<WriteProposal>({
    url: proposalUrl(id) + '/confirmations', method: 'POST', data: { decision },
    requestOptions: { successMessage: decision === 'confirm' ? '工序已写入' : '草稿已拒绝' },
  })
}

export function listAgentNotifications({ page, pageSize }: ListQuery) {
  return request<Page<AgentNotification>>({ url: '/agent/notifications', params: { page, pageSize } })
}
