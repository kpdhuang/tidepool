# 判断模型（Decision）

> 这个项目的核心不是「怎么回」，而是「**该不该说、说多少、说完怎么解释**」。
> 本文是判断层的可读规范；实现见 [src/policy/decision.ts](../src/policy/decision.ts)。

## 1. 一条消息会发生什么

```
消息进来
  → 安全边界（陌生人 / 白名单 / 隐私边界）
  → 关系 + 场合（熟悉度 / 吵架 / 接梗 / 冷场 / 深夜）
  → 策略（峰谷 / 被叫 / 预算 / 限流 / 拟人漏回）
  → Decision
  → 说 / 沉默 / 延后 / 离开
  → 事件日志 + 沉默观测
```

**每条消息都有 Decision，包括沉默。** 没有「悄悄丢掉」这条路径。

## 2. Decision 长什么样

```ts
{
  action: 'speak' | 'ignore' | 'defer' | 'leave',
  reason: ReasonCode,        // 唯一真源：src/core/reasons.ts
  source: 'policy' | 'humanize' | 'schedule' | 'safety' | 'governor' | 'command',
  confidence: 0..1,          // 这次判断有多确定
  at: ISO,
  chatId,
  capability?, messageId?,
  tier?, budgetTokens?,      // 说的时候用哪档模型
  expiresAt?,                // 延后/沉默到什么时候失效
  context?: { activity, label, multiplier },  // 峰谷环境
  evidence?,                 // 掷骰子概率、来源参数
}
```

四个动作的含义：

| action | 含义 | 例子 |
|---|---|---|
| `speak` | 回 | 被 @、主人提问、谷价掷中 |
| `ignore` | 这次不回 | 峰价没被叫、陌生人、吵架、隐私边界 |
| `defer` | 晚点回 | 上班时的复杂问题攒到下班 |
| `leave` | 不在场 | 离线时段、随机「人不在」空档 |

## 3. 可解释性约定

1. 每个 `ignore / defer / leave` 都必须有 `reason` 和 `source`
2. 每个 reason 都必须能翻成中文标签 + 一句人话（`decision-text.ts` 编译期校验）
3. 低把握（`confidence < 0.6`）的沉默在仪表盘标出来
4. `!why` 能看最近判断、今日沉默原因分布、判断来源分布
5. 沉默 10 分钟内对方是否追问，会写进 `data/silence-outcomes.jsonl`，并可微调下次接话概率

## 4. 与治理内核的关系

判断层产出 `Decision`；发送/身体治理产出 `GovernanceVerdict`：

```
Decision.action speak  → allow
Decision.action ignore → deny(reason)
Decision.action defer  → defer(waitMs)
```

身体侧永远不产生 `defer`（实时模式会把 defer 降级成 deny）。详见 [GOVERNANCE-KERNEL.md](GOVERNANCE-KERNEL.md)。

## 5. 边界与不可逆

- **隐私边界优先于被叫**：群里打听住址/电话/证件，不接
- **吵架/不熟的群**：不主动插话
- **主人私聊**：不受静默/峰谷/边界限制，但仍受发送治理约束
- **身体 stop**：由调用方声明 `hardException`，内核不写死

## 6. 怎么加一个原因

1. 在 `src/core/reasons.ts` 加码
2. 在 `src/app/decision-text.ts` 补中文标签 + 人话解释
3. 在对应判断分支产出 `Decision`
4. 在 `src/eval/scenarios.ts` 加一个合成场景（含预期动作/原因）
5. `npm run eval` + `npm test`

漏第 2 步会编译失败；漏第 4 步评测覆盖率会下降。

## 7. 还没做到的

- 结果学习只做到「沉默后是否被追问 → 微调参与概率」，完整的「说完被接住 → 调整判断」还没做
- 关系模型只有熟悉度 + 沉默后悔率，没有话题边界/禁忌
- 判断层还没有独立的 benchmark 基线，只有合成场景回归
