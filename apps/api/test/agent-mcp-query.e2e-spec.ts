import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { agentFixture } from './fixtures/agent-fixture'

describe('MCP new mold query', () => {
  let ctx: Awaited<ReturnType<typeof agentFixture>>
  beforeAll(async () => { ctx = await agentFixture() })
  afterAll(async () => { await ctx?.close() })

  it('keeps a single fuzzy result as a candidate and filters soft-deleted molds', async () => {
    const admin = await ctx.account('admin', true)
    const reader = await ctx.account('reader')
    const a = await ctx.mold(admin, '-a', {
      partNo: ctx.key + 'only', assignments: [{ role: '模钳工', userId: reader.id }],
    })
    const b = await ctx.mold(admin, '-b')
    const query = (input: unknown) => ctx.tool(reader.token, 'search_molds', input)
    expect(await query({ q: ctx.key + 'model', pageSize: 1 })).toMatchObject({ match: 'candidates', total: 2, pageSize: 1 })
    expect(await query({ q: ctx.key + 'only' })).toMatchObject({ match: 'candidates', total: 1, list: [{ id: a.id }] })
    expect(await query({ code: a.code, mine: true })).toMatchObject({ match: 'exact', total: 1 })
    expect(await query({ code: b.code, mine: true })).toMatchObject({ match: 'none', total: 0 })
    await admin.agent.delete('/api/molds/' + b.id).set('Origin', ctx.cookieOrigin).send({ version: b.version }).expect(200)
    expect(await query({ code: b.code })).toMatchObject({ match: 'none', total: 0 })
    expect(await query({ q: ctx.key + 'model' })).toMatchObject({ match: 'candidates', total: 1 })
  })

  it('matches the platform details, overdue stages and achievement report', async () => {
    const admin = await ctx.account('report-admin', true)
    const mold = await ctx.mold(admin, '-report')
    await admin.agent.patch('/api/molds/' + mold.id + '/stages/S90')
      .set('Origin', ctx.cookieOrigin).send({ version: 1, planDate: '2001-01-04' }).expect(200)
    const target = { kind: 'id', value: mold.id }
    expect(await ctx.tool(admin.token, 'get_mold_detail', { target })).toMatchObject({
      id: mold.id, url: ctx.publicOrigin + '/molds/' + mold.id, stages: expect.arrayContaining([expect.objectContaining({ code: 'S90', delayed: true })]),
    })
    expect(await ctx.tool(admin.token, 'get_mold_progress_summary', { target })).toMatchObject({
      delayedCount: 1, delayedStages: [expect.objectContaining({ code: 'S90' })], asOf: expect.any(String),
    })
    const report = await admin.agent.get('/api/molds/achievement').query({ year: 2001, month: 1 })
    const mcp = await ctx.tool(admin.token, 'get_mold_achievement', { year: 2001, month: 1 })
    expect(mcp.list).toEqual(report.body.data.month)
    const stageReport = await ctx.tool(admin.token, 'get_mold_achievement', { year: 2001, month: 1, dimension: 'stage' })
    const link = new URL(stageReport.url)
    expect(Object.fromEntries(link.searchParams)).toEqual({ year: '2001', month: '1', dimension: 'stage' })
  })
})
