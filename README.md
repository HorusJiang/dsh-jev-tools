# dsh-jev-tools

[English](README.en.md) · **中文**

<img src="docs/banner.png" width="100%" alt="dsh-jev-tools · DeepSeek Harness × Jev">

<p align="center">
  <a href="https://www.npmjs.com/package/dsh-jev-tools"><img src="https://img.shields.io/npm/v/dsh-jev-tools?style=flat-square&label=npm&color=cb3837" alt="npm version" /></a>
  <a href="https://github.com/HorusJiang/dsh-jev-tools/actions/workflows/ci.yml"><img src="https://github.com/HorusJiang/dsh-jev-tools/actions/workflows/ci.yml/badge.svg" alt="CI status" /></a>
  <a href="https://github.com/HorusJiang/dsh-jev-tools/blob/main/package.json"><img src="https://img.shields.io/node/v/dsh-jev-tools?style=flat-square" alt="node engine" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue?style=flat-square" alt="license: MIT" /></a>
</p>

**让 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 在长输出里找到相关片段，在交付前核对每一条声明。** 插件把 [Jev](https://typesafe.ai) 接入工具调用流程，也提供可离线使用的 BM25 排序。

比如你让智能体修复一个解析器。它从长文件中找到了相关函数，随后声称“空输入测试已通过”。如果没有测试输出，`jev_gate` 会在本地返回 `review`，并将这条声明标为 `not_addressed`。这一步不消耗 API 额度。

## 快速开始

```bash
dsh plugin --profile web add dsh-jev-tools
```

1. 把 `web` 换成正在使用的 profile。也可以在 DSH 插件页搜索 `dsh-jev-tools` 并启用。单独执行 `npm install` 只会下载依赖，DSH 还需要在 profile 中注册插件。
2. 在 **设置 → 插件 → dsh-jev-tools** 保存 [TypeSafe API key](https://console.typesafe.ai/keys)，或设置 `TYPESAFE_API_KEY`。想先离线体验，可以跳过此步，使用下方的本地配置。
3. 在会话中输入 **`/jev-status`**。即使没有密钥，也能查看开关、凭据来源、端点、判断次数和跳过原因。

> **配置密钥前请确认数据范围。** 默认配置允许将部分工具输出和当前任务文本发送至 `https://api.typesafe.ai`。不配置密钥时，插件不会发送远程请求。

## 哪些操作会自动发生

| 场景 | 默认行为 | 你会看到什么 |
|---|---|---|
| 大型工具输出 | 估算超过 2,000 tokens 且任务上下文足够时，按相关性选择片段 | 精简前后用量和省略标记。节省不足 15% 时保留原文 |
| 网页抓取或搜索 | 从 300 tokens 起筛查面向智能体的可疑指令 | 分数达到 0.75 时提醒。即使剪枝命中缓存也会重现已知告警 |
| 技能目录较大 | 目录至少有 15 项时，按任务推荐技能 | 置信度达到 0.3 时给出建议，智能体自行决定是否使用 |

筛查和剪枝可以共用一次请求，分别处理结果。网页即使没有触发剪枝，也可能接受筛查。告警只作提醒，未收到告警的网页仍须当作不可信数据。

## 智能体可调用的工具

| 工具 | 何时使用 | 返回结果 |
|---|---|---|
| `jev_ask` | 对同一份材料批量提问 | 是非概率、多选一或分级评分 |
| `jev_gate` | 交付前核对最多 16 条声明 | 逐条判定、原因码和整体建议 |
| `jev_recall` | 开启 `recall` 后，按通知中的 `resultId` 取回原文 | 分页文本，支持 `offset` 和 `maxTokens`，默认每页约 1,024 tokens |

### 交付前怎样核对证据

把下面的参数交给 `jev_gate`，可以复现开头的例子。

```json
{
  "request": "Handle empty input in the parser.",
  "claims": ["The empty-input test passed."]
}
```

| 整体建议 | 触发条件 | 下一步 |
|---|---|---|
| `review` | 缺少证据、只有粘贴的文本，或支持程度不足 | 补跑验证，检查原始输出 |
| `escalate` | 引用失效、输入被截断、判定失败或存在明确反证 | 查明冲突或错误后再交付 |
| `auto` | 最新可信引用支持全部声明，且通过置信度和完整性检查 | 仍由宿主或用户决定是否交付 |

**从 0.1.x 升级时请注意**，默认的 `trustedTools` 为空。要允许 `auto`，请把输出受控的验证工具同时加入 `trustedTools` 和 `upload.tools`。工具成功执行后，将通知中的 `evidenceRef` 加入上例，省略 `evidence`。不要信任通用终端或网页工具。

引用仅限同一智能体、同一轮次，五分钟后失效。内存最多保留 32 条，每条上限为 128,000 个 UTF-16 码元。闸门不会执行测试，也无法证明测试覆盖了所有改动。

## 选择剪枝策略

| `prune.strategy` | 如何选择片段 | 远程排序 |
|---|---|---|
| `legacy`（默认） | 保留首尾和高分片段，再按相关性补足最低比例 | Jev |
| `bm25`（实验） | 在本地按关键词排序，保护错误和任务标识符 | 无 |
| `hybrid`（实验） | 简单标识符查询唯一命中时使用本地排序，其余合并 BM25 与 Jev 的名次 | 按需 |

以下片段放在插件挂载行的 `config` 下。它只对本地读取和搜索结果做排序，关闭自动网页筛查与技能建议。若已配置密钥，显式调用 `jev_ask` 和 `jev_gate` 仍可发起远程请求。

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

实验策略的预算包含省略标记。受保护内容放不下时，插件保留原文并提醒。想先观察效果，可设置 `prune.shadow: true`，此时只记录选择结果，远程判定仍可能计费。

### 为什么没有切换默认策略

针对 [Issue #2](https://github.com/HorusJiang/dsh-jev-tools/issues/2)，我们用 48 个合成任务检查两段证据能否同时保留。每题都需要从两处读取上限和已用量，算出剩余额度。

| 估算文本预算 | 固定首尾 | 随机抽样均值 | BM25 |
|---|---:|---:|---:|
| 2,048 tokens | 0% | 3.1% | 4.2% |
| 4,096 tokens | 0% | 10.7% | 8.3% |

全文对照组全部答对。BM25 与随机抽样的相对表现随预算变化。实验没有使用真实 Jev 回放，也没有测量智能体编程成功率。详见[评测方法与回放格式](docs/benchmark.md)。

## 数据边界与运行限制

| 功能 | 可能发送到判定端点的内容 |
|---|---|
| 剪枝与筛查 | 被选中的工具输出或网页正文。剪枝还会发送当前任务文本 |
| 技能推荐 | 任务文本、技能名称与说明 |
| 主动提问与交付核验 | 提问材料、问题、请求、声明、证据正文和可选交付物 |

自动上传需要同时满足功能白名单和 `upload.tools`，后者默认包含 `read`、`grep`、`glob`、`web_fetch`、`web_search`。设为空列表会阻止自动工具结果上传，也会跳过这些工具的本地剪枝。技能推荐与主动调用独立运行。

所有 Jev 请求都检查常见密钥特征和 `upload.exclude` 中的自定义子串，匹配时忽略大小写。过滤可能漏检。处理敏感项目时，请限制工具范围并检查端点。详见[安全政策](https://github.com/HorusJiang/dsh-jev-tools/blob/main/SECURITY.md)。

<details>
<summary>配置速查与默认值</summary>

| 设置 | 默认值 | 说明 |
|---|---|---|
| `enabled` / `ledger.enabled` | `true` / `true` | 插件和本地台账开关 |
| `apiKeyEnv` | `TYPESAFE_API_KEY` | 凭据名称 |
| `baseUrl` | `https://api.typesafe.ai` | 自动追加 `/v1/systemone` |
| `model` | `jev-latest` | 可固定为 `jev-1.16.0`，固定后拒绝工具覆盖和响应版本不符 |
| `sessionCallLimit` / `prune.perTurnLimit` | `200` / `3` | 每会话总额度与每轮自动判断额度 |
| `prune.minTokens` / `prune.minTaskChars` | `2000` / `12` | 输出长度门槛与任务最少字符数 |
| `prune.headLines` / `prune.tailLines` | `40` / `40` | 默认策略的首尾目标行数 |
| `prune.keepHigh` / `prune.minKeepRatio` | `0.5` / `0.2` | 默认策略的高分保留阈值与最低保留比例 |
| `prune.maxTokens` / `prune.minSaving` | `2048` / `0.15` | 实验策略的文本预算与所有策略的最低节省比例 |
| `screen.minTokens` / `screen.threshold` | `300` / `0.75` | 默认只筛查 `web_fetch` 和 `web_search` |
| `suggest.minCatalogSize` / `suggest.minConfidence` | `15` / `0.3` | 技能目录规模与最低推荐分数 |
| `prune.shadow` / `recall` | `false` / `false` | 试运行与原文回取 |

</details>

## 排查与验证

先查看 `/jev-status`。台账记录用量、耗时和跳过原因。宿主提供存储域时可持久化，否则只保留在内存中。查看节省量时，请同时看 DSH 原生截断的基线覆盖率。

| 状态 | 建议操作 |
|---|---|
| `no-key` / `unauthorized` | 核对密钥来源和目标端点 |
| `too-small` / `task-too-vague` | 检查输出长度，补充要查找的对象 |
| `privacy` / `budget-turn` | 查看排除规则或本轮已用额度 |
| `timeout` / `circuit-open` | 每次请求连同重试共限 10 秒。连续三次暂时性故障后暂停 30 秒 |

**兼容性范围** 已验证 DSH 0.3.0-rc.5 的补丁合成和 0.4.0-alpha.1 的工具 schema。完整桌面会话和真实 Jev 1.16.0 质量仍待验证。

### 从源码运行

使用 Node.js 24.2 或更高版本运行测试与离线评测。已构建的插件入口另在 Node.js 20 上检查。

```bash
npm ci
npm test
npm run benchmark
node scripts/check-tarball.mjs
```

[更新日志](CHANGELOG.md) · [阈值依据](docs/s0-trigger-rate.md) · [本地开发](docs/dev-workflow.md) · [发布流程](https://github.com/HorusJiang/dsh-jev-tools/blob/main/RELEASING.md) · [MIT 许可证](LICENSE)
