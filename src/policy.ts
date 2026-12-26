/** Check values before JSON escaping can hide paths or line breaks. */
export function sensitive (value: unknown, exclude: readonly string[] = []): boolean {
  const blocked = [
    /(?:^|[\\/\s"'])\.(?:env(?:\b|_)|ssh\b|aws\b|npmrc\b|netrc\b|git-credentials\b)/i,
    /\b(?:id_rsa|id_ed25519|credentials\.json)\b/i,
    /-----BEGIN [\w ]*PRIVATE KEY-----/i,
    /\b(?:sk-[\w-]{16,}|gh[pousr]_\w{20,}|npm_\w{20,}|AKIA[A-Z0-9]{16}|bearer\s+\S{8,})/i,
    /(?:password|api[_-]?key|access[_-]?token|authorization|secret)["']?\s*[:=]\s*\S/i,
  ]
  const denied = exclude.filter(Boolean).map(s => s.toLowerCase())
  const check = (s: string): boolean => blocked.some(pattern => pattern.test(s)) || denied.some(part => s.toLowerCase().includes(part))
  const visit = (v: unknown, depth: number): boolean => {
    if (depth > 64) return true
    if (typeof v === 'string') return check(v)
    if (!v || typeof v !== 'object') return false
    return Object.entries(v).some(([key, item]) => check(key + ':x') || visit(item, depth + 1))
  }
  return visit(value, 0)
}

/** Shared by all backend instances of one plugin mount. One half-open probe. */
export class Circuit {
  private failures = 0
  private until = 0
  private probing = false
  constructor (private readonly now = Date.now) {}
  enter (): boolean {
    if (!this.until) return true
    if (this.probing || this.now() < this.until) return false
    this.probing = true
    return true
  }
  finish (failed: boolean): void {
    if (this.until && !this.probing) return
    this.probing = false
    if (!failed) { this.failures = this.until = 0; return }
    if (++this.failures >= 3) this.until = this.now() + 30_000
  }
}
