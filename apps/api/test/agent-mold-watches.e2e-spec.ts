import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { agentFixture } from './fixtures/agent-fixture'

describe('Agent mold completion watch', () => {
  let ctx: Awaited<ReturnType<typeof agentFixture>>
  beforeAll(async () => { ctx = await agentFixture() })
  afterAll(async () => { await ctx?.close() })

  async function setup(suffix: string) {
    const admin = await ctx.account('admin-' + suffix, true)
    const subscriber = await ctx.account('subscriber-' + suffix)
    const mold = await ctx.mold(admin, '-' + suffix)
    const target = { kind: 'id', value: mold.id }
    const create = () => ctx.tool(subscriber.token, 'create_mold_watch', { target, stageCode: 'S90' })
    const list = () => ctx.tool(subscriber.token, 'list_mold_watches', {})
    const notify = () => subscriber.agent.get('/api/agent/notifications').expect(200)
    const complete = () => admin.agent.patch('/api/molds/' + mold.id + '/stages/S90').set('Origin', ctx.cookieOrigin)
      .send({ version: 1, completeDate: '2001-01-01' }).expect(200)
    const process = async () => {
      const { MoldWatchWorkerService } = await import('@/modules/agent/watches/mold-watch-worker.service')
      return ctx.app.get(MoldWatchWorkerService).processBatch()
    }
    return { admin, subscriber, mold, create, list, notify, complete, process }
  }

  it('delivers once after the caller disconnects, including event replay', async () => {
    const s = await setup('replay')
    const watch = await s.create()
    expect(watch).toMatchObject({ status: 'pending' })
    await s.complete()
    await s.process()
    await ctx.prisma.$executeRaw`UPDATE "mold_stage_completion_events" SET "processed_at" = NULL WHERE "mold_id" = ${s.mold.id}`
    await s.process()
    expect((await s.notify()).body.data).toMatchObject({
      total: 1, list: [{ watchId: watch.id, moldUrl: ctx.publicOrigin + '/molds/' + s.mold.id }],
    })
    expect(await s.list()).toMatchObject({ total: 1, list: [{ id: watch.id, status: 'matched' }] })
    expect(await s.create()).toMatchObject({ status: 'already_completed' })
  })

  it('delivers only after the completion date draft is confirmed', async () => {
    const s = await setup('confirmation')
    const watch = await s.create()
    const draft = await ctx.tool(s.admin.token, 'prepare_stage_update', {
      target: { kind: 'id', value: s.mold.id }, stageCode: 'S90', changes: { completeDate: '2001-01-01' },
    })
    expect(draft).toMatchObject({ status: 'pending' })
    await s.process()
    expect((await s.notify()).body.data.total).toBe(0)

    await s.admin.agent.post('/api/agent/write-proposals/' + draft.id + '/confirmations')
      .set('Origin', ctx.cookieOrigin).send({ decision: 'confirm' }).expect(200)
    await s.process()
    expect((await s.notify()).body.data).toMatchObject({
      total: 1, list: [{ watchId: watch.id, message: expect.stringContaining('2001-01-01') }],
    })
  })

  it('delivers a large set of subscriptions across multiple transactions', async () => {
    const s = await setup('fanout')
    const active = await s.create()
    const disabled = await ctx.account('disabled-fanout')
    await ctx.prisma.user.update({ where: { id: disabled.id }, data: { enabled: false } })
    const base = await ctx.prisma.agentMoldWatch.findUniqueOrThrow({ where: { id: active.id } })
    await ctx.prisma.agentMoldWatch.createMany({
      data: Array.from({ length: 58 }, (_, i) => ({
        ...base, id: 'fanout-' + ctx.key + '-' + String(i).padStart(2, '0'),
        userId: i < 28 ? disabled.id : s.subscriber.id,
      })),
    })

    await s.complete()
    expect(await s.process()).toBeGreaterThan(1)
    expect(await s.process()).toBe(0)
    expect((await s.notify()).body.data.total).toBe(31)
    expect(await ctx.prisma.agentNotification.count({ where: { userId: disabled.id } })).toBe(0)
    expect(await ctx.prisma.moldStageCompletionEvent.count({
      where: { moldId: s.mold.id, processedAt: { not: null } },
    })).toBe(1)
  })

  it('serializes enrollment with completion and ignores cancelled, expired or disabled watchers', async () => {
    const race = await setup('race')
    const [result] = await Promise.all([race.create(), race.complete()])
    await race.process()
    expect((await race.notify()).body.data.total).toBe(result.status === 'pending' ? 1 : 0)

    const cancelled = await setup('cancel')
    const watch = await cancelled.create()
    expect(await ctx.tool(cancelled.subscriber.token, 'cancel_mold_watch', { id: watch.id })).toMatchObject({ status: 'cancelled' })
    const expired = await setup('expire')
    const exp = await expired.create()
    await ctx.prisma.$executeRaw`UPDATE "agent_mold_watches" SET "expires_at" = now() - interval '1 second' WHERE "id" = ${exp.id}`
    const disabled = await setup('disabled')
    await disabled.create()
    await ctx.prisma.user.update({ where: { id: disabled.subscriber.id }, data: { enabled: false } })
    await Promise.all([cancelled.complete(), expired.complete(), disabled.complete()])
    await cancelled.process()
    for (const s of [cancelled, expired]) expect((await s.notify()).body.data.total).toBe(0)
    const rows = await ctx.prisma.$queryRaw<Array<{ id: string }>>`SELECT id FROM "agent_notifications" WHERE "user_id" = ${disabled.subscriber.id}`
    expect(rows).toEqual([])
  })
})
