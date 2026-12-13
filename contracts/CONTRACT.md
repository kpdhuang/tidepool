# 契约冻结（v0.7 起）

v1.0 的承诺是「配置键、事件字段连续两个小版本无破坏性变化」。从 v0.7 开始，下面这些表面
按**只增不减**管理：

| 表面 | 唯一真源 | 闸门 |
|---|---|---|
| 配置顶层键 / `model` 键 | `src/config.ts` 的 `TidepoolConfig` | `tests/contracts.test.ts` 的 `satisfies` |
| 运行事件字段 | `src/app/event-store.ts` 的 `AgentEvent` | 同上 |
| 判断原因码 | `src/core/reasons.ts` 的 `REASON_CODES` | 冻结清单 + `decision-text` 编译期覆盖 |
| 记忆 / 消息 / 能力 | `contracts/*.schema.json` | 带 `v` 字段，升级必须配迁移器 |

## 允许的改动

- **新增**配置键、事件字段、原因码：可以，但必须同时
  1. 在 `tests/contracts.test.ts` 登记；
  2. 写进 `CHANGELOG.md` 的当前版本；
  3. 给旧配置/旧事件一个默认值（缺字段不能崩）。
- **删除、改名、改语义**：不允许直接做。先加新字段、保留旧字段至少两个小版本，
  并写迁移器（配置走 `config-check`，记忆走 `v` 迁移）。

## 每次发布前

```bash
npm run build
node --test dist/tests/contracts.test.js
node dist/src/cli/eval.js --baseline eval-baseline.json   # CI 也会跑
```
