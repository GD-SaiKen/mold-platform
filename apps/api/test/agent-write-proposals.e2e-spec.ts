import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { agentFixture } from './fixtures/agent-fixture'

describe('MCP write proposals', () => {
  let ctx: Awaited<ReturnType<typeof agentFixture>>
  beforeAll(async () => { ctx = await agentFixture() })
  afterAll(async () => { await ctx?.close() })

  it('previews saved values without touching the stage and reads a proposal only as its owner', async () => {
    const admin = await ctx.account('admin', true)
    const writer = await ctx.account('writer', false, { S90: ['progress', 'planDate'] })
    const mold = await ctx.mold(admin, '-proposal')
    await admin.agent.patch('/api/molds/' + mold.id + '/stages/S90').set('Origin', ctx.cookieOrigin)
      .send({ version: 1, planDate: '2001-01-04', startDate: '2001-01-05', progress: 55 }).expect(200)
    const prepare = (changes: unknown) => ctx.tool(writer.token, 'prepare_stage_update', {
      target: { kind: 'code', value: mold.code }, stageCode: '试模打样', changes,
    })
    expect(await prepare({ progress: 0, completeDate: null })).toMatchObject({ error: { code: 'forbidden' } })
    expect(await prepare({ progress: 101 })).toHaveProperty('error')
    expect(await prepare({ unknown: 'unexpected' })).toHaveProperty('error')
    expect(await prepare({ progress: 55 })).toMatchObject({ status: 'no_change', currentValues: { progress: 55 } })
    const draft = await prepare({ progress: 0, planDate: null })
    expect(draft).toMatchObject({
      status: 'pending', changes: { progress: { from: 55, to: 0 }, planDate: { from: '2001-01-04', to: null } },
      confirmationUrl: ctx.publicOrigin + '/agent/write-proposals/' + draft.id,
    })
    expect(new Date(draft.expiresAt).getTime() - Date.now()).toBeGreaterThan(29 * 60_000)
    expect(draft.changes).not.toHaveProperty('startDate')
    expect(await ctx.prisma.moldStage.findUnique({ where: { moldId_code: { moldId: mold.id, code: 'S90' } } }))
      .toMatchObject({ version: 2, progress: 55 })
    expect(await ctx.tool(writer.token, 'get_write_proposal', { id: draft.id })).toMatchObject({ id: draft.id })
    expect(await ctx.tool(admin.token, 'get_write_proposal', { id: draft.id })).toMatchObject({ error: { code: 'not_found' } })

    ctx.scopes.set(writer.token, 'molds:read')
    expect(await prepare({ progress: 100 })).toMatchObject({ error: { code: 'insufficient_scope' } })
  })
})
