# 治理内核：让「等一会儿」和「立刻停」共用一套裁决

> 结论先说：**骨架能合，时间语义不能合。** 内核不试图把两者合成一种行为，而是把「差异」变成显式参数。

## 1. 三态裁决

```ts
type GovernanceVerdict =
  | { outcome: 'allow'; hard?: boolean }
  | { outcome: 'deny'; reason: string }
  | { outcome: 'defer'; waitMs: number; reason: string };
```

- 社交侧：`speak → allow`、`ignore → deny`、`defer → defer`
- 身体侧：只有 `allow / deny`，永远不产生 `defer`
- 两侧共用：`reason` 原因表（码在 [reasons.ts](../src/core/reasons.ts)，中文在 [decision-text.ts](../src/app/decision-text.ts)）、限流窗口（[rate-window.ts](../src/core/rate-window.ts)）、静默时段（[quiet-hours.ts](../src/core/quiet-hours.ts)）

## 2. 时间模式：唯一不能合的地方

```ts
type TimeMode = 'deferrable' | 'realtime';
```

`enforceTimeMode()` 做两件事：

1. `realtime` 下的 `defer` **降级成 deny('no-wait-realtime')**
   —— 社交里「等 5 分钟再发」是分寸，物理里「等 3 秒再前进」是事故。
2. `hardException` 优先于一切：调用方声明「这次不可拒绝」，裁决改写成 `allow(hard)`。

## 3. stop 和 wait 为什么能共存

不是把两个 `if` 塞进同一条判断链，而是：

| 概念 | 归属 | 表达方式 |
|---|---|---|
| 等一会儿（wait/defer） | **裁决输出** | `defer`，仅在 `deferrable` 模式成立 |
| 立刻停（stop） | **请求声明** | `hardException: true`，由调用方（身体）声明 |
| 谁在控制（lease） | **策略原因** | `deny('teleop-lease')`，不是内核特性 |
| 自主移动确认（confirm） | **策略原因** | `deny('needs-confirmation')`，不是内核特性 |

内核不写死「stop 最重要」——它只提供「硬例外」这个插槽；身体侧把 stop 填进去，社交侧不填。
这样两边共享裁决形态，但各自保留「什么不可让步」的理解。

## 4. 现状与迁移

已完成：

- `src/core/governance.ts`：三态裁决 + 时间模式 + 硬例外插槽
- `src/core/rate-window.ts`：滑动窗口限流，身体治理已改用
- `src/core/quiet-hours.ts`：跨午夜静默判断
- `BodyGovernor.evaluate()` 返回 `GovernanceVerdict`，`gate()` 保留给现有调用方
- `decision-text.ts` 补齐身体侧原因（teleop-lease / needs-confirmation / battery-low / bad-params / hourly-limit / daily-limit / no-wait-realtime 等）

没做（按优先级）：

1. ✅ `send-governor` 窗口改用公共 `countInWindow`（行为不变，测试兜底）
2. ✅ `send-governor` 增加 `toGovernanceVerdict`（`send → allow`，`wait → defer`，`skip → deny`），保留原三态兼容层
3. `policy.Decision` 增加 `verdict` 视图，让 `!why` / 仪表盘统一读同一套三态
4. 身体侧把 `timeMode` 显式传到 BodyRuntime 日志，方便以后接 speak/look 这类可延迟动作

## 5. 不合并清单

- 社交的 `wait` 语义（晚点回更像人）：留在社交策略
- 身体的 `stop/急停` 硬例外：留在身体策略
- 身体的 lease/confirm：留在身体策略
- 两侧的「来源分级」（主人/管理员/陌生人 ↔ owner/agent/teleop）：只共享词汇，不共享实现

一句话：**内核合的是裁决形态和原因表，不合的是时间和不可逆性；差异全部变成显式参数，而不是两套代码。**
