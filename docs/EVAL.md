# 社交判断评测（合成场景）

目标：把「该不该说」变成可回归的检查，而不是靠感觉。**不包含任何真实聊天记录**，全部是假号、合成消息。

## 跑一次

```bash
npm run eval                        # 全部场景
node dist/src/cli/eval.js --json    # 机器可读，CI 用
node dist/src/cli/eval.js --scenario quiet-hours --verbose
node dist/src/cli/eval.js --baseline eval-baseline.json   # 与基线比，回归则退出 1
node dist/src/cli/eval.js --write-baseline eval-baseline.json  # 策略稳定后更新基线
```

输出示例：

```
✅ peak-group-not-called  2/2  误回=0 误沉默=0 低把握=0
✅ offpeak-casual-miss   1/1  误回=0 误沉默=0 低把握=1
...
场景 10/10 通过 · 步骤 11/11 · 误回 0 · 误沉默 0 · 低把握沉默 2
```

有失败退出码为 1，可直接接 CI。

## 场景长什么样

`src/eval/scenarios.ts`：

```ts
{
  id: 'quiet-hours',
  name: '凌晨不打扰',
  config: { quietHours: { from: '23:30', to: '07:30' } },
  messages: [
    { id: 's5m1', at: '2026-12-01T19:00:00Z', chatType: 'group',
      chatId: '1000000003', senderId: '1000000004', text: '还没睡？',
      expected: 'silent', reason: 'quiet-hours' },
  ],
}
```

- 用 `Agent + FakeModel` 回放，不联网、不花钱
- 时钟按消息逐条拨动，峰的谷/静默/上下班都能测
- 随机行为（拟人漏回）用 `seed` 固定，结果可重复
- `expected: 'speak' | 'silent'`，可选 `reason` 精确到原因码

## 指标

| 指标 | 含义 |
|---|---|
| `matched / total` | 判断正确的步骤 |
| `falseReply` | 该沉默却说了（打扰） |
| `falseSilence` | 该说却沉默（失职） |
| `lowConfidenceSilence` | 低把握沉默（拟人漏回/随机没掷中） |

「低把握」不是错，但它多了会显得冷淡；这是以后调参的主要观察项。

## 加场景

1. 在 `SCENARIOS` 里加一条，用假号 `100000000x`、假群 `100000000x`
2. 想清楚**预期**：该说还是该沉默，原因码填不填
3. `npm run eval`；失败就按输出修策略或改预期（改预期要有理由）

## 现状

- 18 个场景：峰价没被叫、被 @、主人提问、谷价没掷中、凌晨、陌生人、白名单外、故意漏回、额度用完、主人在群里叫、
  上班问题攒到下班、群里接话、话题聊够收尾、谷价刷屏、同一句话不同关系、群里打听私事、主人自己问私事、沉默后悔率提升接话
- 覆盖策略层 + 安全边界 + 拟人漏回 + defer/话题轮数；还没覆盖关系模型
- 基线：`eval-baseline.json` 记录当前指标；CI 用 `--baseline` 拦回归
