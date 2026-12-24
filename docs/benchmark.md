# Issue #2 · Offline ranking evaluation / 离线排序评测

Run `npm ci` then `npm run benchmark` from the checkout using Node 24.2+.
No network call is made by the benchmark. The default 48 generated cases ask a deterministic
reader to subtract spent capacity from a limit. Each has two required facts among 48 blocks.
This is a synthetic stress test, not a reproduction of the issue author's private sessions
or a measurement of agent coding success. The reader sees only the retained text.
The complete input must solve every case before comparison.

在源码目录执行上述命令。默认数据为 48 个双证据合成样本，任务是根据上限和用量计算剩余额度。
全文必须可以正确作答。该实验不代表真实智能体的代码修改成功率，也没有读取会话记录。

| 2048 estimated tokens | Complete evidence | Task success |
|---|---:|---:|
| Full control (uncapped) | 100% | 100% |
| Head and tail | 0% | 0% |
| Random, mean over seeds 1–8 | 3.1% | 3.1% |
| BM25 | 4.2% | 4.2% |
| BM25 with protected identifiers and errors | 4.2% | 4.2% |

The BM25 minus random paired 95% bootstrap interval spans −3.9 to +8.1 percentage points.
At 4096 tokens random reached 10.7% and BM25 8.3%. The default stays unchanged.
Hybrid skips remote ranking only for a simple lookup with one identifier hit.
Review multi-fact cases in shadow mode before deployment.

上述区间跨过零。默认排序策略保持不变，仅在简单的单标识符定位场景尝试本地短路。
双证据任务建议先观察影子模式结果。

## Replay / 回放

Supply a local JSON array with `Get-Content -Raw path/to/cases.json | node scripts/benchmark.mjs --stdin`.
An illustrative fixture follows. Its scores are synthetic. Do not publish confidential traces.

```json
[{
  "id": "example",
  "query": "remaining capacity",
  "text": "limit=10\n\nspent=2",
  "facts": ["limit=10", "spent=2"],
  "expected": 8,
  "dsh": "limit=10",
  "replay": {"model":"fixture", "scores":[0.7,0.6], "inputTokens":100, "latencyMs":12}
}]
```

Use unique IDs, one pinned response model and exactly one probability per production
`chunkText` block in order. Supply replay data for all rows or none. The optional
`dsh` field holds the actual host output, reported separately without a budget.
For a new task family replace the deterministic reader and fixtures together.
Keep development and held-out files separate. Never tune on the held-out run.

回放输入须使用唯一 ID、同一模型版本和生产分块顺序，每段一个相关性分数。示例仅验证接口。
模型记录必须完整覆盖全部样本，否则拒绝比较。可选 dsh 字段用于记录宿主实际输出。
开发集和留出集单独运行，变更任务类型时需同步更换判题器。

- Fixed 80/20 head/tail, seeded random, BM25, protected BM25, Jev and hybrid use 1024, 2048, 4096 and 8192 estimated text-token ceilings. Full, host and legacy controls run separately. The estimator is the plugin's approximation. Notices and media are excluded.
- Budget overflow counts as a miss here. Production preserves the original and records the skip. The benchmark measures selection before minimum-savings, cache, quota and shadow controls.
- `delta95` resamples paired case differences against the seed-averaged random control 1000 times with seed 42. Intervals describe these fixtures only. Inspect payload size as well as success.
- Latency includes selection plus recorded remote time when used. Jev input and estimated USD use recorded usage and the repository price constant. These exclude agent inference, repeated calls, recall and other end-to-end costs.
- 无回放时不显示 Jev、混合和历史模型组。预算包含省略标记，不含通知和媒体。评测超预算计失败，线上保留原文。成本与延迟只覆盖选择和已记录的模型请求，不能推算整轮净收益。
