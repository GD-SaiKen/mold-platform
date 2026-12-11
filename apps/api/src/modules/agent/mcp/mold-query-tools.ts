import { Injectable } from '@nestjs/common'
import type { McpServer } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { businessDate } from '@/common/time/business-date'
import { MoldsService, MoldReportsService, achievementDimensions } from '@/modules/molds'
import type { McpPrincipal } from './mcp-oauth.service'
import { registerTool } from './mcp-tool'
import { findMold, moldTarget, moldUrl, pageInput } from './mold-target'

const assignment = z.object({ role: z.string(), userId: z.string().nullable(), displayName: z.string() })
const moldSummary = z.object({
  id: z.string(), code: z.string(), species: z.string(), category: z.string(), partNo: z.string(),
  productName: z.string(), status: z.string(), version: z.number(), progress: z.number(),
  doneCount: z.number(), delayedCount: z.number(), assignments: z.array(assignment), url: z.string(),
})
const stage = z.object({
  id: z.string(), code: z.string(), name: z.string(), role: z.string(), progress: z.number(), version: z.number(),
  planDate: z.string().nullable(), startDate: z.string().nullable(), completeDate: z.string().nullable(),
  delayed: z.boolean(), updatedBy: z.string().nullable(), reportedAt: z.string().nullable(), writableFields: z.array(z.string()),
})
const metric = z.object({
  planned: z.number(), onTime: z.number(), late: z.number(), unfinished: z.number(), overdue: z.number(),
  numerator: z.number(), denominator: z.number(), rate: z.number().nullable(), completionRate: z.number().nullable(),
})
const metricRow = metric.extend({
  month: z.string().optional(), person: z.string().optional(), personKey: z.string().optional(),
  stage: z.string().optional(), stageName: z.string().optional(),
})
const moldInput = z.strictObject({ target: moldTarget })
const searchInput = pageInput.strict().extend({
  code: z.string().trim().min(1).max(100).optional(),
  q: z.string().trim().min(1).max(100).optional(), mine: z.boolean().optional(),
}).refine((input) => !(input.code && input.q), '请分别使用精确编码或关键词')
const searchOutput = z.object({
  match: z.enum(['exact', 'candidates', 'none']),
  list: z.array(moldSummary), total: z.number(), page: z.number(), pageSize: z.number(), asOf: z.string(),
})

@Injectable()
export class MoldQueryTools {
  constructor(private readonly molds: MoldsService, private readonly reports: MoldReportsService) {}

  register(server: McpServer, principal: McpPrincipal, origin: string) {
    const { actor } = principal
    registerTool(server, principal, 'molds:read', 'search_molds',
      '用精确模具编码定位，或者用机种、品号、品名查候选。单条关键词结果仍是候选。',
      searchInput, searchOutput, async ({ code, q, mine, page, pageSize }) => {
        const asOf = businessDate(new Date())
        if (code) {
          const mold = await this.molds.findByCode(actor, code, asOf, mine)
          return { match: mold ? 'exact' : 'none', total: mold ? 1 : 0, page, pageSize, asOf,
            list: mold && page === 1 ? [moldSummary.parse({ ...mold, url: moldUrl(origin, mold.id) })] : [] }
        }
        const result = await this.molds.list(actor, { q, mine, page, pageSize }, asOf)
        return { ...result, asOf, match: result.total ? 'candidates' : 'none',
          list: result.list.map((mold) => ({ ...mold, url: moldUrl(origin, mold.id) })) }
      })

    registerTool(server, principal, 'molds:read', 'get_mold_detail', '按模号或 ID 查看新模和全部工序',
      moldInput, moldSummary.extend({ material: z.string(), remark: z.string(), stages: z.array(stage), asOf: z.string() }),
      async ({ target }) => {
        const asOf = businessDate(new Date())
        const mold = await findMold(this.molds, actor, target, asOf)
        return { ...mold, asOf, url: moldUrl(origin, mold.id) }
      })

    registerTool(server, principal, 'molds:read', 'get_mold_progress_summary', '按既有业务规则汇总新模进度和延期',
      moldInput, moldSummary.extend({ stageCount: z.number(), delayedStages: z.array(stage), asOf: z.string() }),
      async ({ target }) => {
        const asOf = businessDate(new Date())
        const { stages, ...mold } = await findMold(this.molds, actor, target, asOf)
        return { ...moldSummary.parse({ ...mold, url: moldUrl(origin, mold.id) }), asOf, stageCount: stages.length,
          delayedStages: stages.filter((item) => item.delayed) }
      })

    registerTool(server, principal, 'molds:read', 'get_mold_achievement', '使用与平台一致的达成率统计口径',
      z.strictObject({ year: z.number().int().min(1).max(9999).optional(), month: z.number().int().min(1).max(12).optional(),
        dimension: z.enum(achievementDimensions).default('month') }),
      z.object({ year: z.number(), month: z.number().nullable(), dimension: z.enum(achievementDimensions), asOf: z.string(),
        list: z.array(metricRow), total: metric, quality: z.object({
          missingPlan: z.number(), invalidPlan: z.number(), completedWithoutPlan: z.number(),
        }), url: z.string() }),
      async ({ year, month, dimension }) => {
        const asOf = businessDate(new Date())
        const reportYear = year ?? Number(asOf.slice(0, 4))
        const report = await this.reports.achievement({ year: reportYear, month }, asOf)
        const filter = new URLSearchParams({ year: String(reportYear), dimension })
        if (month) filter.set('month', String(month))
        return { year: reportYear, month: month ?? null, dimension, asOf, list: report[dimension], total: report.total,
          quality: report.quality, url: origin + '/molds/achievement?' + filter }
      })
  }
}
