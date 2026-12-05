# ADR-0004：SurfCore 记忆的导入映射

- 状态：已采纳
- 日期：2026-12-01

## 背景

旧机器上有 600 条 SurfCore 记忆卡（`memory-card.json`），结构与本项目的 `MemoryRecord v1` 不同。
需要一次性、可重放、可审计地迁移，且**真实记忆不得进入仓库**。

## 源数据事实

- 600 条，`kind` 只有两类：`firstMeet`(1)、`owner`(599)
- `importance` 为 0–100 的整数
- 字段远多于本项目的记录结构（title/detail/speaker/botReply/groupId 等）

## 映射规则

| 目标字段 | 来源 | 规则 |
|---|---|---|
| `id` | `id` | 原样保留；重复即报错 |
| `text` | `text` → 兜底 `title` | 两者都空则报错 |
| `kind` | `kind` | 见下表；未知值落到 `episode` |
| `weight` | `importance` | `importance / 100`，夹到 0..1 |
| `source` | `platform` + `source` | `surfcore:<platform>:<source>` |
| `tags` | 原 `tags` + 派生 | 追加 `platform:*`、`kind:*`（原始 kind）、`group:*` |
| `status` | — | 一律 `active`（记忆卡本身即活跃集） |
| `createdAt` | `createdAt` | 非法则用注入的 `now` |
| `updatedAt` | `lastSeenAt` → 兜底 `createdAt` | 非法则用 `createdAt` |

kind 映射：`firstMeet`→`fact`，`preference`→`preference`，`skill`→`skill`，
`meme`/`slang`→`meme`，其余（含 `owner`）→`episode`。

`owner` 映射为 `episode` 是有意的：它们是「主人说过的话」这类事件，而不是稳定事实；
原始 kind 保留在 tag 里，需要时仍可筛出。

## 后果

- 导入是幂等的（按 id 覆盖），可重复执行。
- 输出格式与 `JsonStorage` 一致（`{ v: 1, records: [...] }`），可直接加载。
- `data/` 已加入 `.gitignore`；真实记忆只存在于本机。
- 未映射的富字段（title/botReply 等）仍保留在原始资料包中，后续如需可升 v2 迁移。
