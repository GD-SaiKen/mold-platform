import { NotFoundException } from '@nestjs/common'
import { z } from 'zod'
import type { CurrentUserVo } from '@/modules/auth/vo/current-user.vo'
import { MoldsService, stageDefinitions } from '@/modules/molds'

export const moldTarget = z.strictObject({ kind: z.enum(['id', 'code']), value: z.string().trim().min(1).max(100) })
export type MoldTarget = z.infer<typeof moldTarget>
export const stageInput = z.string().trim().min(1).max(60)
export const pageInput = z.object({
  page: z.number().int().min(1).max(100_000).default(1),
  pageSize: z.number().int().min(1).max(100).default(10),
})

export async function findMold(molds: MoldsService, actor: CurrentUserVo, target: MoldTarget, asOf?: string) {
  const mold = target.kind === 'id'
    ? await molds.get(actor, target.value, asOf)
    : await molds.findByCode(actor, target.value, asOf)
  if (!mold) throw new NotFoundException('未找到该模具编码，请先查询并核对')
  return mold
}

export function resolveStageCode(input: string) {
  const matches = stageDefinitions.filter(({ code, name }) => code === input.toUpperCase() || name === input)
  if (matches.length !== 1) throw new NotFoundException('工序不存在，请提供工序编码或完整标准名称')
  return matches[0].code
}

export function moldUrl(origin: string, id: string) {
  return origin + '/molds/' + encodeURIComponent(id)
}
