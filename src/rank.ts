/** Local scoring shared by runtime and offline replay. */
const terms = (s: string): string[] => s.toLowerCase().match(/\p{Script=Han}|[a-z0-9_.$-]+/gu) ?? []
export function bm25 (texts: readonly string[], query: string): number[] {
  const wanted = new Set(terms(query).filter(t => /[\p{L}\d]/u.test(t)))
  const df = new Map<string, number>()
  let total = 0
  const rows = texts.map(text => {
    const tokens = terms(text)
    total += tokens.length
    const tf = new Map<string, number>()
    for (const token of tokens) if (wanted.has(token)) tf.set(token, (tf.get(token) ?? 0) + 1)
    for (const token of tf.keys()) df.set(token, (df.get(token) ?? 0) + 1)
    return { tf, length: tokens.length }
  })
  const avg = total / rows.length || 1
  return rows.map(({ tf, length }) => {
    let sum = 0
    for (const [token, n] of tf) {
      const count = df.get(token)!
      sum += Math.log(1 + (rows.length - count + 0.5) / (count + 0.5))
        * n * 2.2 / (n + 1.2 * (0.25 + 0.75 * length / avg))
    }
    return sum
  })
}

export function signals (texts: readonly string[], query: string) {
  const ids = new Set((query.match(/[a-zA-Z_][\w.-]*/g) ?? [])
    .filter(s => /[_\d.]|[a-z][A-Z]/.test(s)).map(s => s.toLowerCase()))
  const hits = texts.map(text => terms(text).some(term => ids.has(term)))
  const protect = texts.map((text, i) => hits[i] || /\b(?:error|failed|exception|traceback|exit code [1-9]\d*|contradiction)\b|失败|错误|反例|异常/i.test(text))
  return { protect, exact: hits.filter(Boolean).length === 1 && ids.size === 1
    && /^(?:look up|locate|find|查找|定位)\s*[\w.-]+[?？]?$/i.test(query.trim()) }
}

/** Reciprocal rank fusion avoids interpreting raw probabilities as calibrated relevance. */
export function fuse (local: number[], remote: number[]): number[] {
  const rank = (scores: number[]) => {
    const sorted = [...scores].sort((a, b) => b - a)
    const ranks = new Map<number, number>()
    sorted.forEach((s, i) => { if (!ranks.has(s)) ranks.set(s, i) })
    return scores.map(s => 1 / (10 + ranks.get(s)!))
  }
  const other = rank(remote)
  return rank(local).map((v, i) => v + other[i]!)
}
