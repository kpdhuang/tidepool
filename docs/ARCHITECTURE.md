# 架构与工程底座

## 分层

```
src/core        纯领域：类型、ID、文件锁（禁止 node: 以外的 IO）
src/ports       接口：model / storage / transport / vision / context / web-search
src/adapters    IO 实现：OpenAI、JSON 存储、OneBot、Bing、Florence、TTS
src/policy      决策：时段、活跃度、发言/沉默、话题窗口
src/memory      记忆检索与排序
src/app         用例：Agent、发送治理、上下文、调度、tuning、reflect、assemble
src/composition 组合根：按配置拼装具体实现（如 vision 工厂），允许依赖 adapters/config
src/cli         进程入口：maintenance / tune / reflect / defer-worker / late-worker ...
src/dashboard   只读面板 + 少量本机写接口（HTTP）
  └ routes: device-api / dsh-api / chat-api 各自独立，server.ts 只做路由分发
```

依赖方向：`cli/dashboard → app → ports ← adapters`，`app/policy/memory` 不反向依赖 `cli/dashboard`；
`adapters` 不依赖 `app`；`core` 不碰 IO（`tests/architecture.test.ts` 守着）。

已知的工程折中（有意保留，别当成违规）：

- `bootstrap.ts` / `assemble.ts` 是组合根，允许直接 new 适配器
- `composition/` 只做「按配置选实现」的装配，不做业务
- `app/` 里的值导入适配器只允许白名单（bootstrap/assemble/ops 与类型引用），
  由 `tests/architecture.test.ts` 守着；memory-router / group-prune 已改成注入存储工厂
- dashboard 的 device / dsh / chat 接口已从 `server.ts` 拆出独立模块

## 入口与数据流

```
QQ/NapCat ──WS──▶ OneBotTransport ──▶ Agent.handle
                                   │
                        白名单/陌生人前置屏蔽
                                   ▼
                        PolicyEngine.decide ──▶ ignore / model
                                   ▼
                  ContextBuilder（人格 + 记忆 + 近期对话 + 联网结果）
                                   ▼
                        ModelRegistry（fast / strong）
                                   ▼
                        deliverReply ──▶ SendGovernor ──▶ NapCat
                                   ▼
                  EventStore / ReplyOutcome / Memory
```

运行时数据全在 `data/`（JSON/JSONL，600 权限），路径统一由 `src/app/paths.ts` 给出。

## 闭环（self-*）

| 闭环 | 触发 | 输入 | 输出 | 生效方式 |
|---|---|---|---|---|
| 决策观测 | 每条消息 | EventStore | `data/events.jsonl` | 只读 |
| 接话观测 | 发出后窗口 | ReplyOutcome | `data/outcomes.jsonl` | 只读 |
| 自优化 | 周日 08:40 | events + outcomes | `config/tuning.json` | 重启 tidepool |
| 自学习 | 每天 08:20 | 最近主人对话 | 记忆（tag reflection） | 下一轮 prompt |
| 记忆压缩 | 每天 08:34 | 记忆库 | 归档 + 压缩 | 下一轮检索 |
| 自检 | 每天 08:10 | 服务/端口/队列/权限 | `data/reports/health-latest.json` | 仪表盘/doctor |
| 夜间维护 | 每天 07:55 | 镜像/日志/缓存 | 释放资源 | 当天运行 |

`config/tuning.json` 是可回滚的覆盖层：删掉它或回退该文件再重启，就回到默认参数。
边界由 `src/app/tuning.ts` 限定（概率 0.5–0.95、轮数 2–14、窗口 120–600s）。

## 工程约定

- **构建是原子的**：`scripts/build.sh` 先编 `dist.next` 再替换，避免撞上每分钟的定时任务。
- **改完必跑**：`npm run check`（typecheck + 全量测试）、`bash scripts/doctor.sh`。
- **配置分层**：`config/tidepool.json`（人工）+ `.env`（密钥）+ `config/tuning.json`（机器写）。
- **部署单元**：`deploy/` 是源，`/etc/systemd/system` 是安装副本；改完要 `cp + daemon-reload`。
- **不引入的东西**：改协议端、改设备指纹、夜间登出、随机换 IP——这些是风控放大器，不是优化。

## 后续可解耦项

1. `app/ops.ts` 的 BingSearch 改注入；`enrich/deliver` 的类型引用抽成 ports（Bilibili/Asr/Speaker）。
2. Dashboard 的 `/api/exec`、tasks、settings 继续拆成独立路由模块。
3. `ReplyOutcome` 的消费方（tuning）与生产方（agent）之间用接口隔开，方便换指标。
