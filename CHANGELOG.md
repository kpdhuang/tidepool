# 更新日志

## 未发布

- **风控状态机 + 6 小时冷却**：被 `KickedOffLine` 后写 `qq-cooldown-until`，冷却期内不自动登录；
  dashboard 显示 `logged-in / risk / cooling / qr-pending / offline`，冷却时禁用刷新重启。
  调研与运维规则见 [docs/QQ-RISK.md](docs/QQ-RISK.md)。
- **修复登录后被静默**：net-heal 把「快速登录尝试」也算作 flapping，新号登录后立刻写 `qq-flapping`，
  governor 暂停发送，私聊被 `risk-paused` 静默。现在只把「账号已离线」算 flapping，并清掉误判标记。
- **QQ 协议端抽象**：dashboard 不再硬编码 NapCat，新增 `QqBackend` 接口（二维码同步/读取/重启/版本）；
  NapCat 适配器保留现有行为，SnowLuma 先占位。文档见 [docs/QQ-BACKEND.md](docs/QQ-BACKEND.md)，`TIDEPOOL_QQ_BACKEND` 切换。
- **bot 换号自动校正**：Message 带 OneBot `self_id`，Agent 首次见到新号会更新 `botId` 与策略引擎，
  不再因为配置里的旧号导致 @ 识别不到。
- **修复群聊一直沉默**：关系库并发写会互相覆盖，群熟悉度卡在 0.06，所有群消息被判 `unfamiliar-group`；
  现在关系写入串行 + 原子替换，白名单群按已熟悉（0.5）初始化。另加 `group-mention` 诊断日志。
- **本地试聊与 QQ 共用记忆**：抽 `composition/local-chat`，CLI 与仪表盘都走同一套；
  本地会读总记忆 + 群记忆，聊过的内容写进总记忆（此前只读总记忆、不写记忆，所以和 QQ 侧不一样）。
- **修复登录状态误报**：net-heal 的 `qq-login-needed` 标记会保留最多 15 分钟，dashboard 之前只信标记，
  已登录也显示「掉登录」。现在 `/api/qq/status` 先看 OneBot 实际连接；连上就清标记并返回已登录。
- **二维码改为点击后输出**：设置页不再一打开就显示旧码；点「刷新二维码」才重启 NapCat 并开始输出新码。
- **二维码过期检测/自动重新登录**（上一轮）：`qr.meta` 带 `connected/stale/ageMs`。
- **修复二维码永远过期**：NapCat 快速登录失效后会用二维码登录，但只刷新约 5 次（10 分钟）就停止；
  dashboard 之前一直显示最后一张过期码。现在 `/api/qq/qr.meta` 会标记 `stale`，前端检测到过期且未登录时
  自动重启 NapCat 重新出码，设置页的刷新按钮也会走重新登录；10 分钟内最多自动重试一次。

## v0.5.0 — 2026-12-06

> 第一个「社交判断层」版本：沉默可解释、可回放、可评测；实验线统一标 experimental。


- **去掉「漏回补偿」**：故意漏回（私聊 4% / 群被叫 5%）后不再 10 分钟补一句「刚看到」；
  先装没看见、再承认看见会更刻意。顺带修掉：原 late-worker 把别人的私聊内容补发给了主人。
- 下班补回改措辞：defer-worker 说「现在有空了/刚忙完」，不再假装「刚看到」。
- 待办：README 与 package.json 的定位收拢回「群友的分寸感」，把多平台/身体明确标成同一治理下的延伸。
- 新增 [docs/ROADMAP-v1.md](docs/ROADMAP-v1.md)：社交判断层在 **v0.5.0** 落地；v1.0.0 留给稳定承诺（API/配置/事件字段冻结）。
- **M4 文档/定位收拢**：README 顶部补「一句话」并把通道/身体明确为同一治理下的实验性延伸；
  package.json 描述同步；新增 [docs/DECISION.md](docs/DECISION.md)（判断模型规范）；新增定位/文档回归测试（479 个测试）。
- **实验入口收敛**：Telegram、身体/仿真统一标 experimental（README/STATUS/CHANNELS/INTENT-BODY/仪表盘标题/启动日志），
  主线明确只剩 QQ；Telegram 启用时启动日志给提示。
- **原因码类型化**：新增 `src/core/reasons.ts`（`ReasonCode` 唯一真源），`decision-text` 标签表按码全量校验，
  新增码漏中文解释会编译失败；测试遍历全部原因码。
- **死代码清理**：`tsc --noUnusedLocals --noUnusedParameters` 归零，新增 `npm run typecheck:unused`。
- **解耦/精炼**：`reply-pipeline` 抽出「取上下文 → 选记忆 → 拼风格/联网/身体摘要 → 调模型」，
  `agent.ts` 877 → 815 行；投递/打断/记账仍留在 Agent。
- **解耦/精炼**：`agent.ts` 拆出 `social-context` / `body-commands` / `decision-journal` 三个模块（941 → 877 行），
  判断落账、身体指令、关系场合计算不再堆在编排层。
- **治理内核（M4 架构步）**：`send-governor` 接入内核视图（`toGovernanceVerdict`：send/wait/skip → allow/defer/deny），
  窗口计数改用公共 `countInWindow`；行为不变，测试兜底。
- **M4 文档/定位收拢**：README 顶部补「一句话」并把通道/身体明确为同一治理下的实验性延伸；
  package.json 描述同步；新增 [docs/DECISION.md](docs/DECISION.md)（判断模型规范）；新增定位/文档回归测试（479 个测试）。
- **实验入口收敛**：Telegram、身体/仿真统一标 experimental（README/STATUS/CHANNELS/INTENT-BODY/仪表盘标题/启动日志），
  主线明确只剩 QQ；Telegram 启用时启动日志给提示。
- **原因码类型化**：新增 `src/core/reasons.ts`（`ReasonCode` 唯一真源），`decision-text` 标签表按码全量校验，
  新增码漏中文解释会编译失败；测试遍历全部原因码。
- **死代码清理**：`tsc --noUnusedLocals --noUnusedParameters` 归零，新增 `npm run typecheck:unused`。
- **解耦/精炼**：`reply-pipeline` 抽出「取上下文 → 选记忆 → 拼风格/联网/身体摘要 → 调模型」，
  `agent.ts` 877 → 815 行；投递/打断/记账仍留在 Agent。
- **解耦/精炼**：`agent.ts` 拆出 `social-context` / `body-commands` / `decision-journal` 三个模块（941 → 877 行），
  判断落账、身体指令、关系场合计算不再堆在编排层。
- **治理内核（M4 架构步）**：新增 `src/core/governance.ts` 三态裁决（allow/deny/defer）+ 时间模式
  （deferrable/realtime）+ 硬例外插槽；身体治理改为 `evaluate()` 返回裁决、`gate()` 保留兼容；
  抽公共 `rate-window` / `quiet-hours`；身体原因接进 `decision-text` 中文表；设计见 [docs/GOVERNANCE-KERNEL.md](docs/GOVERNANCE-KERNEL.md)。
- **M3 完成**：沉默结果开始回流策略——沉默后被追问的比例记进关系库，下次接话概率最多 +25%；
  评测新增「老被追问就更愿意接」场景（共 18 个）。`!why` 可看「沉默之后 x/y 被追问」。
- **M3 进展**：隐私边界（群里打听住址/电话/证件不接，reason `boundary-topic`）+ 沉默后结果观测
  （`data/silence-outcomes.jsonl`：对方有没有再追问/@，`!why` 显示「沉默之后：x/y 被追问」）；
  评测新增「群里打听私事」「主人自己问私事」两个场景（共 17 个）。
- **M3 起步**：新增关系状态（`data/relations.json`：群/人熟悉度）与场合识别（吵架/接梗/冷场/深夜）；
  策略层对「吵架」「不熟的群」不再主动插话，接梗时略提高参与概率；`!why` 已能显示对应原因。
  评测新增「同一句话、不同关系」场景（共 15 个）。
- **M2 完成**：合成场景评测 `npm run eval`，14 个场景（含 defer、接话、话题收尾、刷屏），
  指标含误回/误沉默/低把握；支持 `--baseline` 对比基线防回归，CI 已接入；文档见 [docs/EVAL.md](docs/EVAL.md)。
- **M1 完成**：统一 `Decision` 对象（动作/原因/来源/置信度/失效时间/模型档位），放到 `src/policy/decision.ts`；
  策略引擎直接返回 `Decision`，agent 不再做二次适配；`defer` / `leave` 也产出判断；所有沉默事件带来源与把握，
  `!why` 与仪表盘显示「策略/拟人/作息/边界/风控」、置信度和「低把握」标记。

## v0.4.0 — 2026-12-06

身体（Intent Body）从契约走到「主机侧可玩」，并把仿真/测试补齐。

### 身体（主机侧）

- `BodyPort` 契约 + `MockBody` / `WsBody` / `createBody` 工厂
- `BodyGovernor`：stop 永远放行、agent 需确认、遥控租约、速度/时长限幅、每小时/每日上限
- QQ 指令：`!body`、`!body 前进 30 厘米`、`!body 停`、`!body why`（走 L3，不调模型）
- 身体在场摘要（电量/位置/障碍）进入聊天上下文
- 仪表盘 `/body` 面板：遥控、一句话、遥测、实时俯视图（轨迹/车头/感知点）
- 动作审计 `data/body-events.jsonl`

### 仿真与测试

- `src/sim/world.ts`：2D 差速车运动学、AABB 碰撞、5 线雷达、电量、bump
- `src/sim/gateway.ts`：零依赖 WebSocket 网关，实现同一套 hello/ack/telemetry 契约
- `node dist/src/cli/body-sim.js --port 8765 --wall 1.5`
- `npm run body:test`：前进 0.3m / 转 90° / 撞墙停 / 低电否决 / 感知变化 / WS 往返
- `npm run body:sim`、`node dist/src/cli/robot.js ws://...`

### 其它

- 包含 v0.3.0 / v0.3.1 的多平台通道（Telegram 可选）与身体接口
- 修复：D 按钮读取 dsh-remote 真实地址；主人私聊保留硬上限；B 站字幕重试与 BV 绑定

## v0.2.1 — 2026-12-04

稳定性修复，不改行为参数。

### 修复

- kiosk：`size-allocate` 回调参数写错，屏幕有信号时会 Traceback
- kiosk：HDMI 未连接时 sway 崩溃循环 → 启动器先等 HDMI，插上自动起
- kiosk：运行时 sway 配置移到 `/etc/tidepool/sway-kiosk.conf`，仓库保持白纸
- 脚本：`TIDEPOOL_ROOT` 改为按脚本位置推导，root 下运行 `net-heal` / `admin-helper` 不再找不到仓库
- 安装脚本同步以上变更

### 验证

- 369 个测试通过
- CI 隐私检查 0 命中
- doctor 15/15

## v0.2.0 — 2026-12-03

这一版从「能聊」修到「像正常对话」，并补上记忆学习和自优化闭环。

### 对话行为

- **通道隔离**：私聊不再混入群记录，群/私聊历史分文件；私聊按 10 分钟空闲切线程
- **单线程调度**：一次只处理一条消息，私聊优先，群消息排队；发送出口加跨进程锁
- **@ 线程锚定**：群里被 @ 后以该消息开 thread，只跟本群同一话题，5 分钟 / 8 轮闭环收尾
- **私聊保发**：首条 0.2–0.8s，逐句 2.5–4.5s；绕过软限速、失败重试，风控暂停仍生效
- 潜水/午休空档里被 @ 仍然回；随机插话关闭

### 记忆与学习

- **即时学习**：主人明确说出的偏好/事实零成本入长期记忆，归一化去重
- **每日消化**：08:25 把 24h episode 碎片提炼成 durable facts，原文归档
- **记忆隔离**：私聊只读 private/owner/shared，群只读本群/shared；历史群记忆兼容
- thread 持久化，重启不丢锚点

### 自优化 / 自检

- 每周日 08:40 tune：events + outcomes → 有界参数建议 → `config/tuning.json` → 重启生效，可回滚
- 发送瞬断自动重试；dashboard 绑定检查；原子构建避免定时任务撞车
- 新增 `scripts/risk-report.sh` + `docs/RISK.md`（风控能力/残留风险/阈值）

### 工程

- 369 个测试（v0.1.0 为 286）
- dashboard `server.ts` 565→395 行，device/dsh/chat 接口拆独立模块
- 新增 `composition/` 层；app 不再直接 new 存储适配器
- `docs/ARCHITECTURE.md` 分层与闭环文档

## v0.1.0 — 2026-12-02

首个 alpha 版本。跑在一台便宜 Linux 小主机上的 QQ 群友。

### 行为设计（本项目的重点）

- **花钱决定说话**：API 峰谷价格 → 群聊里的接话频率、模型档位、每日预算
- **决策可回放**：`!why` 逐条解释每次说 / 不说；仪表盘时间轴
- **隐私单向门**：私聊记忆不进群；群聊内容私聊可见
- **主动性闸门**：静默 / 追问 / 旧事三类候选，受每日上限与预算占比约束（`!drive`）

### 能力

- QQ 私聊 / 群聊（NapCat + OneBot v11）
- 本地识图（Florence-2 + tesseract）、本地 TTS（sherpa-onnx）、ASR（faster-whisper）
- 分层记忆（各群独立文件 + 总记忆互通）、每周合并、总记忆压缩
- 仪表盘 + 全屏 kiosk、决策时间轴、设置页
- 主人指令 40+ 条：状态、日志、记忆、提醒、兴趣、提案、语音、表情包
- 自主维护：健康巡检、备份、定时互联摄入、提案审批

### 工程

- 286 个测试；分层架构（core / ports / adapters / app）由架构测试守护
- 零运行时依赖（只用 Node 内置模块 + 外部命令）
- 白纸打包：`scripts/package.sh` 产出无数据 / 无密钥 / 无个人号的发布包
- 安装契约：`AGENTS.md` + `scripts/doctor.sh`（15 项自检）

### 已知限制

- alpha：只有一台机器验证过；接口可能变
- 识图 / TTS / ASR / B站桥 均为可选，缺了会降级（见 `docs/DEGRADATION.md`）
