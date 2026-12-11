import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { AuditService } from '@/modules/audit/audit.service'
import { agentFixture } from './fixtures/agent-fixture'

describe('Agent web confirmation', () => {
  let ctx: Awaited<ReturnType<typeof agentFixture>>
  beforeAll(async () => { ctx = await agentFixture() })
  afterAll(async () => { await ctx?.close() })

  async function setup(suffix: string) {
    const admin = await ctx.account('admin-' + suffix, true)
    const writer = await ctx.account('writer-' + suffix, false, { S90: ['progress'] })
    const mold = await ctx.mold(admin, '-' + suffix)
    const prepare = () => ctx.tool(writer.token, 'prepare_stage_update', {
      target: { kind: 'id', value: mold.id }, stageCode: 'S90', changes: { progress: 100 },
    })
    const draft = await prepare()
    const endpoint = '/api/agent/write-proposals/' + draft.id
    const confirm = (decision = 'confirm') => writer.agent.post(endpoint + '/confirmations')
      .set('Origin', ctx.cookieOrigin).send({ decision })
    const stage = () => ctx.prisma.moldStage.findUniqueOrThrow({ where: { moldId_code: { moldId: mold.id, code: 'S90' } } })
    return { admin, writer, mold, draft, endpoint, confirm, stage }
  }

  it('accepts only the owner and writes once through parallel confirmation and retry', async () => {
    const s = await setup('once')
    await s.admin.agent.get(s.endpoint).expect(404)
    await s.admin.agent.post(s.endpoint + '/confirmations').set('Origin', ctx.cookieOrigin).send({ decision: 'confirm' }).expect(404)
    await s.writer.agent.get(s.endpoint).expect(200)
    expect((await s.stage()).progress).toBe(0)
    await s.writer.agent.post(s.endpoint + '/confirmations').set('Origin', ctx.cookieOrigin)
      .send({ decision: 'confirm', changes: { progress: 10 } }).expect(400)
    const results = await Promise.all([s.confirm().expect(200), s.confirm().expect(200)])
    expect(results[0].body.data).toEqual(results[1].body.data)
    expect((await s.confirm().expect(200)).body.data).toEqual(results[0].body.data)
    const stage = await s.stage()
    expect(stage).toMatchObject({ progress: 100, version: 2 })
    const audit = await ctx.prisma.auditLog.findMany({ where: { entityId: stage.id } })
    expect(audit).toHaveLength(1)
    expect(audit[0].changes).toMatchObject({ proposalId: s.draft.id, progress: { from: 0, to: 100 } })
  })

  it('invalidates stale drafts and preserves the newer stage value', async () => {
    const s = await setup('stale')
    await s.admin.agent.patch('/api/molds/' + s.mold.id + '/stages/S90').set('Origin', ctx.cookieOrigin)
      .send({ version: 1, progress: 25 }).expect(200)
    await s.confirm().expect(409)
    expect(await s.stage()).toMatchObject({ progress: 25, version: 2 })
    expect((await s.writer.agent.get(s.endpoint).expect(200)).body.data).toMatchObject({ status: 'invalidated' })
  })

  it('rolls back an audit failure and allows a retry', async () => {
    const s = await setup('rollback')
    vi.spyOn(ctx.app.get(AuditService), 'append').mockRejectedValueOnce(new Error('synthetic audit failure'))
    await s.confirm().expect(500)
    expect(await s.stage()).toMatchObject({ progress: 0, version: 1 })
    expect((await s.writer.agent.get(s.endpoint).expect(200)).body.data).toMatchObject({ status: 'pending' })
    await s.confirm().expect(200)
    vi.restoreAllMocks()
  })

  it('does not write when rejected, expired or no longer authorized', async () => {
    const reject = await setup('reject')
    expect((await reject.confirm('reject').expect(200)).body.data.status).toBe('rejected')
    const expired = await setup('expire')
    await ctx.prisma.$executeRaw`UPDATE "agent_write_proposals" SET "expires_at" = now() - interval '1 second' WHERE "id" = ${expired.draft.id}`
    await expired.confirm().expect(409)
    const forbidden = await setup('forbidden')
    await ctx.prisma.user.update({ where: { id: forbidden.writer.id }, data: { fieldGrants: {} } })
    await forbidden.confirm().expect(403)
    for (const s of [reject, expired, forbidden]) expect(await s.stage()).toMatchObject({ progress: 0, version: 1 })
  })
})
