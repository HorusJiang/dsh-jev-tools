# dsh-jev-tools

**English** · [中文](README.md)

<img src="docs/banner.png" width="100%" alt="dsh-jev-tools · DeepSeek Harness × Jev">

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-jev-tools"><img src="https://img.shields.io/npm/v/dsh-jev-tools?style=flat-square&label=npm&color=cb3837" alt="npm version" /></a>
  <a href="https://github.com/HorusJiang/dsh-jev-tools/actions/workflows/ci.yml"><img src="https://github.com/HorusJiang/dsh-jev-tools/actions/workflows/ci.yml/badge.svg" alt="CI status" /></a>
  <a href="https://github.com/HorusJiang/dsh-jev-tools/blob/main/package.json"><img src="https://img.shields.io/node/v/dsh-jev-tools?style=flat-square" alt="node engine" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue?style=flat-square" alt="license: MIT" /></a>
</p>

**Find relevant passages in long tool results and check the evidence behind each completion claim in [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness).** The plugin integrates [Jev](https://typesafe.ai) into the tool pipeline and offers offline BM25 ranking.

Suppose an agent finds the parser in a long file and reports that the empty-input test passed. Without test output, `jev_gate` returns `review` locally and marks the claim `not_addressed`. That check costs no API call.

## Quick start

```bash
dsh plugin --profile web add dsh-jev-tools
```

1. Replace `web` with your active profile. You can also search for `dsh-jev-tools` in the DSH plugin page and enable it. A standalone `npm install` downloads the package but leaves profile registration to you.
2. Save a [TypeSafe API key](https://console.typesafe.ai/keys) in **Settings → Plugins → dsh-jev-tools**, or set `TYPESAFE_API_KEY`. For an offline trial, skip this step and use the local configuration below.
3. Enter **`/jev-status`** in a conversation. Even without a key, it shows the plugin state, credential source, endpoint, judgment counts and skip reasons.

> **Review the data boundary before adding a key.** The defaults allow selected tool output and current task text to reach `https://api.typesafe.ai`. Without a key the plugin makes no remote requests.

## What runs automatically

| Scenario | Default behavior | Visible result |
|---|---|---|
| Large tool result | Rank passages above 2,000 estimated tokens with enough task context | Before and after counts and omission markers. Savings below 15% leave the text intact |
| Web fetch or search | Screen for instructions aimed at the agent from 300 tokens onward | A warning at 0.75 or above. A pruning cache hit repeats a known warning |
| Large skill catalog | Consider a suggestion when the catalog has at least 15 entries | A suggestion at confidence 0.3 or above. The agent decides whether to use it |

Screening and pruning can share a request while handling their answers independently. A page can be screened even when pruning is skipped. Warnings are advisory. Treat fetched content as untrusted even when no warning appears.

## Tools the agent can call

| Tool | When to use it | Result |
|---|---|---|
| `jev_ask` | Ask several questions about the same material | Boolean probabilities, a single choice or an ordinal score |
| `jev_gate` | Check up to 16 claims before delivery | Per-claim verdicts, reason codes and an overall recommendation |
| `jev_recall` | Enable `recall` and use the notice’s `resultId` to retrieve the original | Text pages with `offset` and `maxTokens`, defaulting to about 1,024 tokens |

### Checking evidence before delivery

Pass these arguments to `jev_gate` to reproduce the opening example.

```json
{
  "request": "Handle empty input in the parser.",
  "claims": ["The empty-input test passed."]
}
```

| Recommendation | Typical trigger | Next step |
|---|---|---|
| `review` | Missing evidence, pasted text alone or weak support | Run the check and inspect the original output |
| `escalate` | Expired reference, truncated input, failed judgment or strong counterevidence | Resolve the conflict or error before delivery |
| `auto` | The latest trusted reference supports every claim and all confidence and completeness checks pass | The host or user still decides whether to deliver |

**Upgrading from 0.1.x?** The default `trustedTools` list is empty. To allow `auto`, add a narrowly scoped verifier to both `trustedTools` and `upload.tools`. After it succeeds, add the notice’s `evidenceRef` to the example and omit `evidence`. Avoid trusting shells or web tools.

References are scoped to the same agent and turn and expire after five minutes. Memory holds up to 32 entries of at most 128,000 UTF-16 code units each. The gate does not run tests or establish that they cover every change.

## Choosing a pruning strategy

| `prune.strategy` | How passages are selected | Remote ranking |
|---|---|---|
| `legacy` (default) | Keep the ends and high scores, then fill the minimum share by relevance | Jev |
| `bm25` (experimental) | Rank keywords locally and protect errors and task identifiers | None |
| `hybrid` (experimental) | Use local ranking for a simple, unique identifier lookup. Otherwise combine BM25 and Jev ranks | On demand |

Place this snippet under the plugin mount row’s `config`. It ranks local reads and searches and disables automatic web screening and skill suggestions. With a key configured, explicit `jev_ask` and `jev_gate` calls can still make remote requests.

```yaml
prune:
  strategy: bm25
  toolAllowlist: [read, grep, glob]
  maxTokens: 2048
screen:
  enabled: false
suggest:
  enabled: false
recall: true
```

Experimental budgets include omission markers. If protected content cannot fit, the plugin keeps the original and warns. Set `prune.shadow: true` to record decisions without replacing content. Remote judgments can still incur charges.

### Why the default stayed the same

For [Issue #2](https://github.com/HorusJiang/dsh-jev-tools/issues/2), we used 48 synthetic tasks that require two passages. The reader must find both the limit and the amount spent to compute the balance.

| Estimated text budget | Fixed head and tail | Mean random sampling | BM25 |
|---|---:|---:|---:|
| 2,048 tokens | 0% | 3.1% | 4.2% |
| 4,096 tokens | 0% | 10.7% | 8.3% |

The full-text control solved every case. BM25 and random sampling traded places as the budget changed. This run used no live Jev recordings and did not measure coding-agent success. See the [method and replay format](docs/benchmark.md).

## Data and operating limits

| Feature | What can reach the judgment endpoint |
|---|---|
| Pruning and screening | Selected tool results or page text. Pruning also sends current task text |
| Skill suggestions | Task text, skill names and descriptions |
| Explicit questions and delivery checks | State, questions, request, claims, evidence text and optional artifact |

Automatic uploads require both the feature allowlist and `upload.tools`, which defaults to `read`, `grep`, `glob`, `web_fetch` and `web_search`. An empty list blocks automatic tool uploads and also skips local pruning for those tools. Skill suggestions and explicit calls operate independently.

All Jev requests are checked for common secret patterns and case-insensitive substrings in `upload.exclude`. Filters can miss secrets. Restrict tool access and verify the endpoint for sensitive projects. See the [security policy](https://github.com/HorusJiang/dsh-jev-tools/blob/main/SECURITY.md).

<details>
<summary>Settings and defaults</summary>

| Setting | Default | Meaning |
|---|---|---|
| `enabled` / `ledger.enabled` | `true` / `true` | Plugin and local ledger switches |
| `apiKeyEnv` | `TYPESAFE_API_KEY` | Credential name |
| `baseUrl` | `https://api.typesafe.ai` | The plugin appends `/v1/systemone` |
| `model` | `jev-latest` | Pin to `jev-1.16.0` to reject tool overrides and mismatched responses |
| `sessionCallLimit` / `prune.perTurnLimit` | `200` / `3` | Total calls per session and automatic calls per turn |
| `prune.minTokens` / `prune.minTaskChars` | `2000` / `12` | Output threshold and minimum task characters |
| `prune.headLines` / `prune.tailLines` | `40` / `40` | Target lines at each end in legacy mode |
| `prune.keepHigh` / `prune.minKeepRatio` | `0.5` / `0.2` | Legacy high-score cutoff and minimum retained share |
| `prune.maxTokens` / `prune.minSaving` | `2048` / `0.15` | Experimental text budget and minimum savings for all strategies |
| `screen.minTokens` / `screen.threshold` | `300` / `0.75` | Screens only `web_fetch` and `web_search` by default |
| `suggest.minCatalogSize` / `suggest.minConfidence` | `15` / `0.3` | Catalog size and minimum suggestion score |
| `prune.shadow` / `recall` | `false` / `false` | Shadow evaluation and text recall |

</details>

## Troubleshooting and verification

Start with `/jev-status`. The ledger records usage, latency and skip reasons. It persists when the host provides a storage domain and otherwise stays in memory. Read savings alongside the coverage of the native DSH truncation baseline.

| Status | What to check |
|---|---|
| `no-key` / `unauthorized` | Verify the credential source and destination |
| `too-small` / `task-too-vague` | Check output length and specify what to look for |
| `privacy` / `budget-turn` | Check exclusions or calls used this turn |
| `timeout` / `circuit-open` | A request including retries has 10 seconds. Three consecutive transient failures open the circuit for 30 seconds |

**Compatibility.** Checks cover DSH 0.3.0-rc.5 patch composition and 0.4.0-alpha.1 tool schemas. Full desktop sessions and live Jev 1.16.0 quality remain unverified.

### From source

Use Node.js 24.2 or later for tests and offline evaluation. CI also checks the built entry on Node.js 20.

```bash
npm ci
npm test
npm run benchmark
node scripts/check-tarball.mjs
```

[Changelog](CHANGELOG.en.md) · [Thresholds](docs/s0-trigger-rate.md) · [Local development](docs/dev-workflow.md) · [Release process](https://github.com/HorusJiang/dsh-jev-tools/blob/main/RELEASING.md) · [MIT license](LICENSE)
