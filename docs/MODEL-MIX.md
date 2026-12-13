# 模型配比方案：DeepSeek 默认 + GPT 升级通道

> 前提：gpt-6.3-astra 走中转站，当前按 list 价 6% 结算；DeepSeek 走官方 api.deepseek.com。
> 结论先行：**GPT 不做默认模型，只做"升级通道"**。默认 100% DeepSeek，GPT 按请求次数控制在
> 5% 以内（硬上限 3 次/天）。理由见第 1 节；怎么改见第 3–5 节；怎么验收见第 7 节。

---

## 1. 为什么不能纯 GPT

| | GPT-6.3 astra（low） | DeepSeek flash（峰值） |
|---|---|---|
| 单次输入 / 输出 | 5,562 / 36 tokens | 1,526 / 20 tokens |
| 单价（实际扣费口径） | ¥3.90 / ¥15.60 每 M | ¥2.16 / ¥8.64 每 M |
| 单次成本 | ¥0.009–0.022 | ¥0.0035 |
| 1,000 轮/天 | ¥550–660/月 | ¥104/月 |

两个成本因子相乘：

1. **单价 1.8 倍**：中转站按 6% 结算，实付约 ¥3.90/¥15.60 每 M；DeepSeek 峰值 ¥2.16/¥8.64。
2. **输入 3.6 倍**：中转站每次请求自带约 4k 隐藏系统提示，GPT 每次输入 5,562，DeepSeek 只有 1,526。
   这部分按输入计费，且"极少档"（reasoning low）压不下去——low 省的只是输出，今天平均 36 tokens/次。

合计约 **6.4 倍**（同缓存命中率下）；DeepSeek 低峰再半价后是 **12.8 倍**。
**如果 6% 折扣结束**，GPT 回到 list（¥65/¥260 每 M），约 **107 倍**——那时 GPT 只能保留手动开关。

今天实测：机器人 30 次 GPT 轮次，账本记 ¥0.064，按实付单价重算约 ¥0.15–0.7（缓存命中率未知，
见第 6 节——event 没记 cached tokens）。DSH 代理会话另算。

---

## 2. 目标

- 默认模型：DeepSeek flash，`reasoningEffort` 不传（DeepSeek 不接受该参数）。
- GPT：只用于"值得多花钱"的时刻，**硬上限 3 次/天、¥0.5/天**，超限回落 DeepSeek。
- 预算耗尽时**降级而不是静默**：全局 `dailyCostCny` 用完不该让主人消息没人回。
- 账本按模型分别计价；GPT 不参与峰谷折扣（那是 DeepSeek 的计费规则）。
- 所有升级都有 `reason` 可查，能复盘"这 3 次 GPT 值不值"。

---

## 3. 路由矩阵

| 场景 | 档位 | 模型 | reason |
|---|---|---|---|
| 主人运维指令（L3，`/` 命令、面板） | strong | GPT（受配额） | `owner-command` |
| 主人消息含显式升级词（"用gpt"/"深度想"/"认真推理"） | strong | GPT | `explicit-upgrade` |
| 主人对上一轮 DeepSeek 回复否定/追问（同会话、5 分钟内） | strong | GPT，每次升级最多 1 轮 | `escalation` |
| 主人普通提问 / 闲聊 / 群聊被 @ / 接话 / 自主插话 | fast | DeepSeek | 原 reason 不变 |
| GPT 超时 / 5xx / 限流 | fast | DeepSeek 兜底，同一条消息只降级一次 | `strong-fallback` |
| 强档配额用完 / 强档日花费超限 | fast | DeepSeek，记一次 `strong-quota` | `strong-quota` |

关键改动：**把现在的 `owner-question → strong` 改成 `fast`**（`src/policy/engine.ts:250`）。
今天"是个问号就走 GPT"正是纯 GPT 模式的来源；升级改由关键词、追问、L3 三种显式信号触发。

---

## 4. 配置形态

```jsonc
"model": {
  "baseUrl": "https://api.deepseek.com",
  "model": "deepseek-chat",
  "apiKey": "…",
  "pricePerMillion": { "input": 2.16, "output": 8.64, "cacheHitInput": 0.0432 },
  "strong": {
    "baseUrl": "https://wawapii.com/v1",
    "model": "gpt-6.3-astra",
    "apiKey": "…",
    "pricePerMillion": { "input": 3.90, "output": 15.60, "cacheHitInput": 0.078 },
    "params": { "reasoningEffort": "low" }
  },
  "alt": { /* 保留：手动"全部强制 GPT"应急开关 */ }
},
"routing": {
  "strongDailyLimit": 3,
  "strongCostCapCny": 0.5,
  "escalationWindowMs": 300000,
  "upgradeKeywords": ["用gpt", "换gpt", "深度想", "仔细想", "认真推理"]
}
```

要点：

- `model`（fast 默认）换成 DeepSeek；`model.strong` 放 GPT。这样 `ModelRegistry{faster→DeepSeek, strong→GPT}`
  不用改结构，只改配置。
- `model.params` 只给 GPT 配 `reasoningEffort`；DeepSeek 侧不传。
- `alt` 语义不变：面板一键"全部走 GPT"，用于临时兜底；默认 primary=DeepSeek。
- GPT 单价按 **6% 实付口径**填（¥3.90/¥15.60/¥0.078）。价格会变，见第 6 节的校准机制。

---

## 5. 代码改动清单

| 文件 | 改动 |
|---|---|
| `src/config.ts` | 新增 `routing` 段；`strong` 已是现成结构，补 `params` 校验即可 |
| `src/policy/engine.ts` | `owner-question` 降为 `fast`；`decide()` 接收 `strongSpentTodayCny` / `strongUsedToday` |
| `src/app/model-router.ts`（新） | 配额与追问检测：`isUpgradeRequest(text, keywords)`、`isEscalation(turnHistory, now)`、`allowStrong()`；状态落 `data/model-router.json`（跨重启） |
| `src/app/bootstrap.ts` | 装配 router，注入 policy 与 reply 管线 |
| `src/app/reply-pipeline.ts` | GPT 失败时用 `fast` 重试一次；轮次标注实际 `model` |
| `src/app/agent.ts` | 峰谷 `multiplier` 只作用于 DeepSeek（GPT 无峰谷价）；`turn`/event 记 `model`、`cachedPromptTokens` |
| `src/dashboard/server.ts` + `page/*` | "模型"面板：今日 GPT/DeepSeek 次数与花费、GPT 剩余配额；只读接口 `/api/model-usage` 透传中转站余额（key 不出服务端） |
| `scripts/model-usage.mjs` | 增加按模型拆分（`model_stats` 已在 `total` 里有，直接解析） |

不需要动端口、端口契约或 QQ 侧；改动都在服务端装配与策略层。

---

## 6. 账本与对账

现在 `turn.usage.costCny` 有三处偏差，先修：

1. **单价错**：GPT 用 DeepSeek 单价记（2.16/8.64）→ 换成 GPT 自己的价目表（¥3.90/¥15.60/¥0.078）。
2. **峰谷折扣误用**：`agent.ts:740` 对所有模型乘 `multiplier`；GPT 没有低峰半价，只有 provider 的 6%。
   给 router 一个 `priceMultiplierEligible` 标记，GPT 传 1。
3. **缓存命中不可见**：`turn` 事件没落 `cachedPromptTokens`，导致同一次对话不同轮次成本差 5 倍
   （今天账本 0.0014→0.0072 的跳跃就是这个）。把 `cachedPromptTokens` 写进 turn 事件，dashboard 可核对。

**校准机制**：每周跑一次 `node scripts/model-usage.mjs`，对比"今天实际扣费"与"账本合计"。
偏差 >20% 就按 `actual_cost/tokens` 重算单价表；`model_stats` 里有逐模型 token 与 cost，可直接反推。
**6% 折扣若取消**，把 `strong.pricePerMillion` 改回 list（¥65/¥260/¥1.3），并把 `strongDailyLimit` 设 0
——代码不用改，纯配置回退。

---

## 7. 灰度与验收

**P0（配置 + 两处小改，约 1 小时）**
- `model`→DeepSeek，`strong`→GPT，价格表按实付口径；`owner-question`→fast。
- 验收：`npm run build` + 560 测试通过；连续发 10 条私聊，账本里 GPT 轮次 ≤ 关键词/L3 触发的次数；
  峰谷标记只出现在 DeepSeek 轮次。

**P1（路由 + 配额，半天）**
- `model-router.ts` + 追问升级 + 配额 + 失败兜底。
- 验收：模拟脚本连发 20 条（含 5 条"用gpt"、3 条追问），GPT 实际调用 = min(3, 触发数)；
  超限轮次 reason=`strong-quota` 且回复正常；GPT 端点注入 500 时自动回落且只回落一次。

**P2（可观测性，半天）**
- turn 事件补 `model`/`cachedPromptTokens`；面板加模型拆分与剩余配额；`/api/model-usage`。
- 验收：面板数字 = `events.jsonl` 聚合；`model-usage.mjs` 与面板一致；日终对账偏差 <20%。

**P3（校准，一周）**
- 用 `src/eval` 的 26 个场景跑 DeepSeek，人工挑 5 个"难题"对比 GPT 输出，决定关键词与配额是否需要调。
- 一周后看：GPT 次数 ≤ 21、花费 ≤ ¥3.5、主人满意度（有没有"答非所问"）不下降。

**回滚**：`routing.strongDailyLimit=0` 立即停用 GPT；面板切 `alt` 全部强制 GPT；或 git revert。
三种都不需要重启进程（switch 文件每轮读一次）。

---

## 8. 风险

| 风险 | 影响 | 对策 |
|---|---|---|
| 6% 折扣结束 | GPT 变 107 倍 | 价格表改 list + 配额设 0（纯配置） |
| 中转站隐藏 4k prompt | GPT 输入 3.6 倍，省不掉 | 不加新模型；GPT 只做升级通道 |
| 追问升级被滥用 | GPT 次数超预算 | 每次升级只允许 1 轮，5 分钟窗口，配额硬顶 |
| 全局预算误伤 | 主人消息被静默 | 强档预算独立；全局耗尽时降级 DeepSeek 而非 ignore |
| 账本与真实账单分叉 | 面板数字不可信 | 周度对账（第 6 节），偏差 20% 重算单价 |

---

## 9. 不推荐的做法

- **纯 GPT**：6.4 倍→107 倍，且省不下隐藏 prompt。
- **按消息长短/问号自动上 GPT**：今天的 `owner-question→strong` 就是反例，等于纯 GPT。
- **在群里用 GPT**：群聊量最大、价值最低，一律 DeepSeek。
- **把 GPT 当 DeepSeek 的故障转移**：故障时 GPT 更贵且更慢，方向反了——GPT 是能力升级，不是高可用。

---

## 10. 落地记录（2026-12-13）

- 默认模型切到 `deepseek-flash` + `thinking: disabled`（关思考，输出从 42 tokens/次降到 ~10）。
- 强档 `gpt-6.3-astra`，价格按 6% 实付口径 `3.90 / 15.60 / 0.078` 每 M 记账；强档不吃峰谷折扣
  （`agent.ts` 只在 `strongPeakDiscount=true` 时才乘倍率）。
- 路由：群聊永远 fast；主人普通提问降到 fast；`用gpt/换gpt/深度想/仔细想/认真推理`、
  5 分钟内的否定追问、L3 指令才升 strong。上限 3 次/天、¥0.5/天，超限回落 fast。
- 强档 5xx/超时自动降级便宜档重试一次（`reply-pipeline`）。
- `data/model-router.json` 存当天配额与最近 fast 回复时间；重启不清零。
- 面板新增 `/api/model-mix` 与"模型与花费"卡片（只读 `data/events.jsonl`，不访问中转站）。
- 验证：`dist/src/cli/model-check.js` → `deepseek-flash` 380ms、2 tokens、¥0.000041；
  强档探针 `gpt-6.3-astra` 4,359 prompt（3,584 命中缓存）、¥0.00335；568 测试通过。

---

## 11. v2：需求层与模型层解耦（取代关键词直控）

用户反馈：不要"用gpt"这种混控，要的是**连接之后控制需求**，模型是什么不一定。于是控制面改成：

- **唯一控制面 = 需求档位**：省钱 / 标准 / 认真（`data/need-level.json`）。
  - 面板"需求与花费"里点选，下一条消息生效；
  - 或私聊发 `省钱模式` / `标准模式` / `认真模式`；
  - 单条消息说"认真点/仔细点/深入/准确"只覆盖这一条；说"简单说/快点/随便"反之。
- **模型选择完全内部**：省钱/标准 → 便宜档（DeepSeek），认真 → 强档（GPT），
  强档有 3 次/天、¥0.5/天上限，超限回落；失败降级一次。用户输入里不出现任何模型名。
- 档位文件 3 秒轮询刷新，面板改完不用重启；聊天命令写同一个文件。
- 面板卡片从"模型与花费"改为"需求与花费"：档位选择在顶部，下面仍显示花费分布（事实信息，
  不是控制项）。

---

## 12. v3：需求不等于模型档位

- **"认真"是允许上强档，不是强制**：档位设为认真后，寒暄、一句话事实（`今天天气怎么样`）
  判为低需求，仍走便宜档；分析、方案、代码、对比这类任务才上强档。
- **"简单说"约束输出长度**：`need-brief` 把这条的 token 预算封顶到 200，不再单纯换模型。
- 需求分级只看任务本身（长度、疑问、复杂信号），不看模型名；路由原因写入事件
  （`need-quality` / `need-brief` / `need-best` / `low-demand` / `escalation` / `strong-quota`）。
- 主/备模型一键切换从日常设置界面移除，只保留 `/api/settings` 应急入口（见 `docs/RESCUE.md`）。
- 事件新增 `requestId`，把同一条用户消息产生的记录串起来。
- **强档花费预占**：调用前按 ¥0.05 预占每日上限，调用结束（含降级重试）释放；并发调用
  不能同时越过 ¥0.5。日上限 0 或未配置时预占自动关闭。
