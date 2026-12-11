import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { agentFixture } from './fixtures/agent-fixture'

describe('MCP capability catalog', () => {
  let ctx: Awaited<ReturnType<typeof agentFixture>>
  beforeAll(async () => {
    ctx = await agentFixture()
    await ctx.app.listen(0, '127.0.0.1')
  })
  afterAll(async () => { await ctx?.close() })

  it('discovers nine tools, three prompts and three resources over Streamable HTTP', async () => {
    const user = await ctx.account('catalog')
    const client = new Client({ name: 'mold-agent-catalog-test', version: '1' })
    const transport = new StreamableHTTPClientTransport(new URL((await ctx.app.getUrl()) + '/api/mcp'), {
      requestInit: { headers: { Authorization: 'Bearer ' + user.token } },
    })
    try {
      await client.connect(transport)
      const { tools } = await client.listTools()
      expect(tools.map(({ name }) => name).sort()).toEqual([
        'cancel_mold_watch', 'create_mold_watch', 'get_mold_achievement', 'get_mold_detail',
        'get_mold_progress_summary', 'get_write_proposal', 'list_mold_watches', 'prepare_stage_update', 'search_molds',
      ])
      for (const tool of tools) {
        expect(tool.inputSchema.type).toBe('object')
        expect(tool.outputSchema?.type).toBe('object')
      }
      expect((await client.listPrompts()).prompts.map(({ name }) => name).sort())
        .toEqual(['mold-delay-analysis', 'mold-query', 'mold-stage-entry'])
      const prompt = await client.getPrompt({ name: 'mold-query', arguments: { keyword: '试模' } })
      expect(prompt.messages[0]?.content).toMatchObject({ type: 'text', text: expect.stringContaining('试模') })
      const uris = (await client.listResources()).resources.map(({ uri }) => uri).sort()
      expect(uris).toEqual(['field-guide', 'metric-policy', 'stage-dictionary'].map((name) => 'mold-platform://' + name))
      const stageResource = await client.readResource({ uri: 'mold-platform://stage-dictionary' })
      const content = stageResource.contents[0]
      expect(content).toMatchObject({ text: expect.stringContaining('试模打样') })
      ctx.scopes.set(user.token, 'molds:propose')
      expect((await client.listResources()).resources).toEqual([])
      expect((await client.listPrompts()).prompts.map(({ name }) => name)).toEqual(['mold-stage-entry'])
    } finally {
      await client.close()
    }
  })
})
