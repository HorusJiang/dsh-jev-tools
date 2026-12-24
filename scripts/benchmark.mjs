// Offline only. No provider client, environment credentials or session logs.
import fs from 'node:fs'
import { performance } from 'node:perf_hooks'
import { chunkText, pack, reassemble, selectChunks } from '../lib/features/prune.js'
import { resolveSettings } from '../lib/config.js'
import { bm25, signals, fuse } from '../lib/rank.js'
import { estimateCostUsd } from '../lib/request.js'
import { estimateTokens } from '../lib/tokens.js'

const settings = resolveSettings().prune
function fixtures () {
  return Array.from({ length: 48 }, (_, i) => {
    const id = 'worker_' + i
    const a = i * 13 % 48
    const b = (a + 17) % 48
    const query = ['Find ' + id + ' quota', 'Calculate capacity after retries', 'Explain failed capacity check', '计算剩余配额'][i % 4]
    const facts = [id + ' limit=' + (80 + i), (i % 4 === 2 ? 'error ' : '') + 'spent=' + i]
    const text = Array.from({ length: 48 }, (_, j) => {
      let line = 'worker_' + (100 + j) + ' capacity check running'
      if (j === a) line = facts[0]
      if (j === b) line = facts[1]
      return line + '\n' + 'background log '.repeat(60)
    }).join('\n\n')
    return { id: String(i), query, text, facts, expected: 80 }
  })
}
const random = seed => () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 2 ** 32
}
const quantile = (values, p) => [...values].sort((a, b) => a - b)[Math.ceil(values.length * p) - 1]
const mean = xs => xs.reduce((a, b) => a + b, 0) / xs.length
const solve = s => Number(/\blimit=(\d+)/.exec(s)?.[1]) - Number(/\bspent=(\d+)/.exec(s)?.[1])
function fixed (text, budget) {
  const chars = Array.from(text)
  let left = 0, right = chars.length, tokens = 0
  while (left < right && tokens + estimateTokens(chars[left]) <= budget * 0.8) tokens += estimateTokens(chars[left++])
  while (left < right && tokens + estimateTokens(chars[right - 1]) <= budget) tokens += estimateTokens(chars[--right])
  return chars.slice(0, left).join('') + chars.slice(right).join('')
}
function prepare (c) {
  const { facts, text, expected, replay } = c
  if (!facts.length || !facts.every(f => text.includes(f)) || solve(text) !== expected) throw new Error('Invalid full control ' + c.id)
  const chunks = chunkText(text)
  const texts = chunks.map(c => c.text)
  if (replay && (!replay.model || !Array.isArray(replay.scores) || replay.scores.length !== chunks.length ||
    !replay.scores.every(s => Number.isFinite(s) && s >= 0 && s <= 1) ||
    ![replay.inputTokens, replay.latencyMs].every(v => Number.isFinite(v) && v >= 0))) throw new Error('Invalid replay ' + c.id)
  return { chunks, texts }
}
export function evaluate (cases = fixtures(), budgets = [1024, 2048, 4096, 8192], seeds = 8) {
  const rows = []
  if (new Set(cases.map(c => c.id)).size !== cases.length) throw new Error('Duplicate case id')
  if (new Set(cases.map(c => c.replay?.model)).size > 1) throw new Error('Use one replay model and full case coverage')
  if (!cases.length) throw new Error('Empty dataset')
  for (const c of cases) {
    const { query, text, facts, expected, replay } = c
    const { chunks, texts } = prepare(c)
    const render = keep => reassemble(chunks, keep, [], 'en')
    const record = (strategy, budget, fn, remote = false) => {
      const start = performance.now()
      const output = fn()
      const ms = performance.now() - start + (remote ? replay.latencyMs : 0)
      const tokens = estimateTokens(output ?? '')
      if (budget && tokens > budget) throw new Error('Budget exceeded')
      rows.push({ id: c.id, strategy, budget, tokens, ms, input: remote ? replay.inputTokens : 0,
        overflow: Number(output === undefined), success: Number(solve(output ?? '') === expected),
        complete: Number(facts.every(f => output?.includes(f))) })
    }
    record('full', 0, () => text)
    if (typeof c.dsh === 'string') record('host-replay', 0, () => c.dsh)
    if (replay) record('legacy', 0, () => {
      const selection = selectChunks(chunks, replay.scores, settings)
      return 1 - selection.keptTokens / estimateTokens(text) < settings.minSaving ? text : render(selection.keep)
    }, true)
    for (const budget of budgets) {
      const choose = (scores, protect) => {
        const selected = pack(chunks, scores, budget, protect)
        return selected && render(selected.keep)
      }
      record('head-tail', budget, () => fixed(text, budget))
      for (let seed = 1; seed <= seeds; seed++) record('random', budget, () => choose(texts.map(random(seed))))
      record('bm25', budget, () => choose(bm25(texts, query)))
      record('protected-bm25', budget, () => choose(bm25(texts, query), signals(texts, query).protect))
      if (replay) {
        record('jev', budget, () => choose(replay.scores), true)
        const info = signals(texts, query)
        record('hybrid', budget, () => {
          const local = bm25(texts, query)
          return choose(info.exact ? local : fuse(local, replay.scores), info.protect)
        }, !info.exact)
      }
    }
  }
  return Array.from(new Set(rows.map(r => r.strategy + '/' + r.budget)), key => {
    const group = rows.filter(r => r.strategy + '/' + r.budget === key)
    const avg = k => +mean(group.map(r => r[k])).toFixed(3)
    const times = group.map(r => r.ms)
    // Pair on case ID, averaging seeds within a case before resampling.
    const controls = rows.filter(r => r.strategy === 'random' && r.budget === group[0].budget)
    const changes = controls.length ? cases.map(c => mean(group.filter(r => r.id === c.id).map(r => r.success))
      - mean(controls.filter(r => r.id === c.id).map(r => r.success))) : []
    const rng = random(42)
    const bootstrap = changes.length ? Array.from({ length: 1000 }, () =>
      mean(changes.map(() => changes[Math.floor(rng() * changes.length)]))) : []
    const delta95 = changes.length ? [0.025, 0.975].map(p => quantile(bootstrap, p).toFixed(3)).join('..') : '-'
    return { key, cases: new Set(group.map(r => r.id)).size, complete: avg('complete'), success: avg('success'),
      delta95, overflow: avg('overflow'), payload: avg('tokens'), jevInput: avg('input'), jevUsd: +estimateCostUsd(avg('input')).toFixed(7),
      p50ms: +quantile(times, 0.5).toFixed(3), p95ms: +quantile(times, 0.95).toFixed(3) }
  })
}
if (import.meta.main) {
  const cases = process.argv[2] === '--stdin' ? JSON.parse(fs.readFileSync(0, 'utf8')) : fixtures()
  console.log('Offline capacity tasks. Replay models:', [...new Set(cases.map(c => c.replay?.model ?? 'unavailable'))])
  console.table(evaluate(cases))
}
