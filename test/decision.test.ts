import assert from 'node:assert/strict'
import { test } from 'node:test'
import { projectToolSchema, assertSupportedJsonSchema, assertObjectJsonSchema, validateJsonSchemaValue } from '@deepseek-ai/dsh-tools'
import { apply } from '../lib/index.js'
import { createResults, recallTool } from '../lib/results.js'
import { Circuit } from '../lib/policy.js'
import { chunkText, pack, reassemble } from '../lib/features/prune.js'
import { signals, bm25 } from '../lib/rank.js'
import { estimateTokens } from '../lib/tokens.js'
import { evaluate } from '../scripts/benchmark.mjs'

test('DSH 0.4 tool projection, input and output validation with a same-turn reference', async () => {
  const tools = new Map()
  const listeners = new Map()
  apply({
    inject (names, callback) {
      if (names.includes('tools')) callback({ tools: { register (tool) {
        tools.set(tool.name, tool)
        return () => {}
      } } })
    },
    on (name, fn) { listeners.set(name, fn); return () => {} },
    effect () {},
  }, { recall: true, trustedTools: ['verify'], upload: { tools: ['verify'] } })
  assert.equal(tools.size, 3)
  for (const tool of tools.values()) {
    assert.equal(projectToolSchema(tool, true).name, tool.name)
    assertSupportedJsonSchema(tool.output.schema)
    assertObjectJsonSchema(tool.parameters)
  }
  const agent = { id: 'A' }
  const exec = { agent, name: 'verify', callId: '1', signal: new AbortController().signal }
  const turn = n => listeners.get('agent/inbox/claimed')({ agent, message: { content: [] }, turn: n })
  turn(1)
  const d = await listeners.get('tools/post-execute')(exec, { isError: false, content: [{ type: 'text', text: 'ok 7' }] }, async () => ({ kind: 'accept' }))
  const resultId = d.additionalContexts[0].content[0].text.split('=')[1]
  const gate = tools.get('jev_gate')
  const args = { request: 'verify', claims: ['tests pass'], evidenceRef: resultId }
  assert.deepEqual(validateJsonSchemaValue(gate.parameters, args), [])
  const result = await gate.execute(args, exec)
  assert.equal(result.problem, 'no-key')
  assert.deepEqual(validateJsonSchemaValue(gate.output.schema, result), [])
  const recall = tools.get('jev_recall')
  assert.match((await recall.execute({ resultId }, exec)).text, /ok 7/)
  turn(2)
  assert.equal((await gate.execute(args, exec)).problem, 'invalid-request')
  assert.equal((await recall.execute({ resultId }, exec)).text, 'Result unavailable')
})

test('references expire, cannot cross agents, and old results cannot authorize a gate', async () => {
  let now = 0
  const results = createResults(() => 1, () => now)
  const id = results.save('a', 'verified', true)!
  assert.equal(results.evidence('a', id), 'verified')
  assert.equal(results.get('b', id), undefined)
  results.save('a', 'new', true)
  assert.equal(results.evidence('a', id), undefined)
  const tool = recallTool(results)
  const page = await tool.execute({ resultId: id, maxTokens: 1 }, { agent: { id: 'a' }, signal: new AbortController().signal })
  assert.match(page.text, /next offset 4/)
  now = 300000
  assert.equal(results.get('a', id), undefined)
})

test('the circuit admits one recovery probe', () => {
  let now = 1
  const c = new Circuit(() => now)
  for (let i = 0; i < 3; i++) { assert.ok(c.enter()); c.finish(true) }
  assert.equal(c.enter(), false)
  now += 30000
  assert.ok(c.enter())
  assert.equal(c.enter(), false)
  c.finish(false)
  assert.ok(c.enter())
})

test('budget includes markers, protects failures and refuses overflow', () => {
  const text = ['one', 'error: missing', 'three', 'parseConfig', 'five'].map(s => s + ' x'.repeat(120))
  const chunks = chunkText(text.join('\n\n'))
  const { protect } = signals(text, 'look up parseConfig')
  assert.equal(signals(text, 'find parseConfig and explain quota').exact, false)
  const scores = bm25(text, 'look up parseConfig')
  assert.equal(pack(chunks, scores, 90, protect), undefined)
  const selection = pack(chunks, scores, 200, protect)!
  assert.ok(selection.keep[1] && selection.keep[3])
  assert.equal(estimateTokens(reassemble(chunks, selection.keep, [], 'en')), selection.keptTokens)
  assert.ok(selection.keptTokens <= 200)
})

test('offline replay runs ranking arms and rejects incomplete model results', () => {
  const row = { id: 'a', query: 'remaining capacity', text: 'limit=10\n\nspent=2', facts: ['limit=10','spent=2'],
    expected: 8, replay: { scores: [0.2, 0.9], model: 'fixture', inputTokens: 123, latencyMs: 10 } }
  const report = evaluate([row], [1024], 2)
  assert.equal(report.length, 8)
  assert.equal(report.find(r => r.key === 'hybrid/1024').jevInput, 123)
  assert.ok(report.every(r => r.success === 1))
  row.replay.scores.pop()
  assert.throws(() => evaluate([row]), /Invalid replay/)
})
