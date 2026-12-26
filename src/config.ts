/**
 * Plugin settings schema.
 *
 * Every default here is a *measured* decision, not a guess — see
 * `docs/s0-trigger-rate.md` for the numbers behind `minTokens`, `perTurnLimit`
 * and `minCatalogSize`.
 *
 * The settings *namespace* is not declared here: DSH derives it from the mount
 * row id (`cordis.patch.yml`), which therefore has to equal this package's name —
 * that is the address the bundle's own card reads and writes.
 *
 * @module dsh-jev-tools/config
 */

import Schema from '@deepseek-ai/schemastery'
import { isVolatile } from '@deepseek-ai/cosmokit'

/**
 * Read a resolved config value out of its volatile marker.
 *
 * `.volatile()` marks a field as editable from the settings page, and resolving a
 * marked schema wraps that field's value in a marker object — which is how the
 * writer knows which keys it may persist to the profile patch. This plugin only
 * ever wants the *value*, so the marker is unwrapped recursively. It is the same
 * projection the settings provider performs before drawing a form
 * (`plainConfig` in `@deepseek-ai/dsh-settings`), and the reason a first-party
 * plugin can read `config.baseURL` as a string while its schema marks that field
 * volatile.
 *
 * @param value - a resolved config value, possibly marked.
 * @returns the same value with every marker replaced by what it carries.
 */
function plainConfig<T> (value: T): T {
  if (isVolatile(value)) return plainConfig(value.get() as T)
  if (Array.isArray(value)) return value.map(item => plainConfig(item)) as unknown as T
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, child]) => [key, plainConfig(child)])
    ) as unknown as T
  }
  return value
}

/** Where a user creates a TypeSafe API key. Shown as a link in the settings card. */
export const TYPESAFE_KEYS_URL = 'https://console.typesafe.ai/keys'

/**
 * Default System One API root, as a bare host.
 *
 * The path (`/v1/systemone`) is appended by the backend, so this must not carry
 * one. It is a *default*, not the only endpoint: `backends/jev.ts` has always
 * accepted an override, so a self-hosted Jev-compatible server — or a deployment
 * that puts a gateway in front — needs the endpoint to be a setting rather than a
 * constant. Declaring the default once, here, is also what lets the settings
 * schema use exactly the value the backend falls back to.
 */
export const DEFAULT_BASE_URL = 'https://api.typesafe.ai'

/**
 * Default credential reference.
 *
 * Deliberately the same environment variable the official TypeSafe SDK reads,
 * so anyone already using Jev with the official tooling works with no setup.
 */
export const DEFAULT_API_KEY_ENV = 'TYPESAFE_API_KEY'

/**
 * Tools whose bulk output is worth judging for relevance.
 *
 * Measured: at `minTokens` 2000 these covered 76% of oversized results.
 * `pwsh` is deliberately absent — terminal output carries build logs, error
 * traces and file listings whose "irrelevant" parts are often exactly what a
 * debugging step needs, so a cheap judgment must not trim them.
 */
export const DEFAULT_TOOL_ALLOWLIST = ['read', 'grep', 'glob', 'web_fetch', 'web_search']

/**
 * Tools whose output is **not** the user's own material.
 *
 * Screening exists because fetched content is untrusted input: a page can carry
 * text aimed at the agent reading it. Local files are deliberately excluded by
 * default — they are the user's own material, they are read far more often, and
 * screening them would spend the per-turn budget that pruning needs. A user who
 * clones untrusted repositories can add `read` themselves.
 */
export const DEFAULT_SCREEN_ALLOWLIST = ['web_fetch', 'web_search']

/** Resolved settings shape, mirroring {@link Config}. */
export interface JevSettings {
  /** Master switch. Off means both capabilities are inert, exactly like a missing key. */
  enabled: boolean
  /** Environment-variable name the key is resolved from, re-resolved on every operation. */
  apiKeyEnv: string
  /** System One API root, a bare host. The vendor's own path is appended to it. */
  baseUrl: string
  /** Jev model id, an alias or a pinned version. The response's own `model` is what gets recorded. */
  upload: { tools: string[], exclude: string[] }
  recall: boolean
  trustedTools: string[]
  model: string
  /** Hard ceiling on judgments per session, across every capability. */
  sessionCallLimit: number
  prune: {
    strategy: 'legacy' | 'bm25' | 'hybrid'
    maxTokens: number
    enabled: boolean
    /** Estimated-token floor below which a result is not worth judging. */
    minTokens: number
    /** Per-turn judgment ceiling. Measured: uncapped worst turn was 27 triggers ≈ 8.1s. */
    perTurnLimit: number
    toolAllowlist: string[]
    /** Deterministic floor: leading lines always kept. */
    headLines: number
    /** Deterministic floor: trailing lines always kept. */
    tailLines: number
    /** Probability at or above which a segment is kept unconditionally. */
    keepHigh: number
    /** Never reduce a result below this share of its original size. */
    minKeepRatio: number
    /** Give up (return the original) when the achievable saving is below this share. */
    minSaving: number
    /** Give up when the current request is shorter than this, in characters. */
    minTaskChars: number
    /**
     * Judge as usual but change nothing, so a user can see what pruning would
     * have removed before trusting it with their context.
     */
    shadow: boolean
  }
  suggest: {
    enabled: boolean
    /** Only suggest when the catalog is at least this large. Measured: p50 was 29. */
    minCatalogSize: number
    /** Below this probability, stay silent rather than add noise. */
    minConfidence: number
  }
  screen: {
    enabled: boolean
    /** Below this estimated token count there is not enough text to carry an injection. */
    minTokens: number
    /** Injection probability at or above which an advisory warning is attached. */
    threshold: number
    toolAllowlist: string[]
  }
  ledger: {
    enabled: boolean
  }
}

/**
 * Composition-entry schema.
 *
 * Also the declaration a configuration surface dispatches on — and **only fields
 * marked `.volatile()` reach that surface**. `SettingsForms.describe()` derives
 * the form through `volatileForm()`, which returns nothing when a schema has no
 * volatile field, and a write to a non-volatile path is refused. A schema without
 * a single `.volatile()` therefore publishes **no namespace at all**: the bundle's
 * card reads nothing, every toggle stays disabled and both endpoint fields stay
 * blank, with no error printed anywhere.
 *
 * So the fields this bundle's own card draws are volatile: the master switch, the
 * key reference, the endpoint, the model, and the two capability toggles.
 * `test/bundle-contract.test.ts` keeps that set honest. Everything else stays an
 * ordinary composition setting, editable by hand in the profile patch.
 */
export const Config = Schema.object({
  enabled: Schema.boolean()
    .default(true)
    .volatile()
    .description('总开关。关闭后两项自动能力完全失效——与"未配置 key"行为一致，不发任何网络请求。'),
  apiKeyEnv: Schema.string()
    .default(DEFAULT_API_KEY_ENV)
    .volatile()
    .description(`读取 API key 的环境变量名。默认 ${DEFAULT_API_KEY_ENV}（与 TypeSafe 官方 SDK 相同，已在使用官方工具链的人无需配置）。密钥本身永远不会出现在任何响应里。`),
  baseUrl: Schema.string()
    .default(DEFAULT_BASE_URL)
    .volatile()
    .description(`System One 判定端点，填裸主机名（例如 https://jev.example.com）。默认 ${DEFAULT_BASE_URL}；自建的 Jev 兼容服务、或在前面挡了一层网关的部署都要改这里——端点写死会让这些部署的请求发去默认主机，而本插件是 fail-open 的，失败看起来就像什么都没发生。路径 /v1/systemone 由插件追加，不要写进这里。`),
  upload: Schema.object({
    tools: Schema.array(Schema.string()).default([...DEFAULT_TOOL_ALLOWLIST]),
    exclude: Schema.array(Schema.string()).default([]),
  }).description('自动上传工具白名单及额外禁止上传的文本片段'),
  recall: Schema.boolean().default(false).description('在当前轮次短暂保留可回取的原始文本'),
  trustedTools: Schema.array(Schema.string()).default([]).description('允许为交付闸门提供证据的本地验证工具'),
  model: Schema.string()
    .default('jev-latest')
    .volatile()
    .description('使用的 Jev 模型。别名会随版本移动——每次判定都会记录响应里回报的实际作答版本。'),
  sessionCallLimit: Schema.number()
    .default(200)
    .description('单个会话的最大判定次数（所有能力合计）。超出后原样放行并给出说明，不会静默。'),

  prune: Schema.object({
    strategy: Schema.union(['legacy', 'bm25', 'hybrid']).default('legacy'),
    maxTokens: Schema.number().min(1).default(2048),
    enabled: Schema.boolean().default(true).volatile()
      .description('自动剪掉工具结果中与当前任务无关的部分。'),
    minTokens: Schema.number().default(2000)
      .description('只判定超过这个估算 token 数的工具结果。实测：2000 可省下约 32% 的工具结果 token，同时避开"省得少却照样花 300ms"的边际区间。'),
    perTurnLimit: Schema.number().default(3)
      .description('单个 turn 内的剪枝次数上限。实测：不设上限时最坏一个 turn 会触发 27 次（约 8.1 秒）；限 3 次后最坏 0.9 秒。'),
    toolAllowlist: Schema.array(Schema.string()).default([...DEFAULT_TOOL_ALLOWLIST])
      .description('参与剪枝的工具白名单。刻意不含 pwsh——终端输出里的"无关"内容往往是排查所需。'),
    headLines: Schema.number().default(40)
      .description('确定性保底：结果开头的行数永远保留。'),
    tailLines: Schema.number().default(40)
      .description('确定性保底：结果结尾的行数永远保留。'),
    keepHigh: Schema.number().default(0.5)
      .description('相关概率达到此值的片段无条件保留。'),
    minKeepRatio: Schema.number().default(0.2)
      .description('削减下限：任何结果都不会被压到这个比例以下，防止削成空壳。'),
    minSaving: Schema.number().default(0.15)
      .description('若可达削减比例低于此值则放弃剪枝、原样返回——不值得为这点收益引入失真。'),
    minTaskChars: Schema.number().default(12)
      .description('当前任务文本短于此长度时放弃剪枝。实测发现：拿「继续吧」这类极短消息去判相关性，结果基本是噪声——与其用无信息量的任务乱裁，不如不动。'),
    shadow: Schema.boolean().default(false)
      .description('试运行：照常判定与记账，但不真的改动内容，只告诉你"本来会削掉多少、留下什么"。用来在信任剪枝之前先看清它的取舍——判定成本照付，上下文一个字不改。'),
  }).description('工具结果语义剪枝'),

  suggest: Schema.object({
    enabled: Schema.boolean().default(true).volatile()
      .description('当技能目录较大时，每轮至多推荐一个 skill（仅建议，不会替你决定）。'),
    minCatalogSize: Schema.number().default(15)
      .description('技能数量达到此值才启用推荐。实测典型目录有 29 个 skill，此阈值对真实用户必触发、对极简配置保持沉默。'),
    minConfidence: Schema.number().default(0.3)
      .description('最高概率低于此值时不注入任何建议——宁可沉默，不要噪音。'),
  }).description('技能推荐'),

  screen: Schema.object({
    enabled: Schema.boolean().default(true)
      .description('检查抓取到的外部内容里是否有针对 AI 的注入指令（提示注入）。只做提醒，绝不阻断、绝不改写内容。'),
    minTokens: Schema.number().default(300)
      .description('低于此估算 token 数不做注入筛查——太短的文本承载不了注入指令。'),
    threshold: Schema.number().default(0.75)
      .description('注入概率达到此值时附加一条提醒。判定是建议性的：插件不会替你拦截任何内容。'),
    toolAllowlist: Schema.array(Schema.string()).default([...DEFAULT_SCREEN_ALLOWLIST])
      .description('参与注入筛查的工具。默认只查外部抓取（web_fetch / web_search）——本地文件是你自己的材料，且读取频繁。克隆不受信仓库的人可以自己加上 read。'),
  }).description('注入筛查（仅提醒）'),

  ledger: Schema.object({
    enabled: Schema.boolean().default(true)
      .description('把每次判定记入本地台账。台账是校准阈值、核算成本与验证削减效果的唯一依据，建议保持开启。关闭后台账不再记录，/jev-status 会显示"已关闭"。'),
  }).description('判定台账'),
})

/**
 * Resolve a raw composition entry against the schema.
 *
 * `apply` receives whatever the patch declared, which may be `undefined` when
 * the row carries no `config:`.
 *
 * The **standard-schema** path is used on purpose: it is the one the Loader
 * itself takes (`resolveConfig` in cordis is exactly
 * `Config['~standard'].validate(value)` → `result.value`). Either path hands back
 * a `.volatile()` field as a marker object rather than the value it denotes, so
 * {@link plainConfig} unwraps it on the way in **and** on the way out — which
 * makes this function idempotent, because the Loader hands `apply` the config it
 * already resolved (markers included).
 *
 * @param entry - the composition entry, raw or already resolved by the Loader.
 * @returns the fully resolved settings.
 */
export function resolveSettings (entry: unknown): JevSettings {
  const result = Config['~standard'].validate(plainConfig(entry ?? {}))
  if (result instanceof Promise) throw new TypeError('config validation must be synchronous')
  if (result.issues !== undefined) {
    const detail = result.issues.map(issue => issue.message).join('; ')
    throw new TypeError(`invalid dsh-jev-tools config: ${detail}`)
  }
  return plainConfig(result.value) as unknown as JevSettings
}
