# 更新日志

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
