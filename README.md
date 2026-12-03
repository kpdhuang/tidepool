# Tidepool（潮池）

> 给 AI 一个群友的分寸感。

大三时自用的项目，做了几天。本来想打包发给网友，但目录里有自己的记忆、配置和聊天记录，没法直接给；干脆把隐私清干净，开源出来。

**它最实际的用法**：闲鱼几百块收一台小主机（N100 这类就够），装 Linux Server，24 小时专机专用，养一只自己的群友——比拿安卓手机部署省心：systemd 托管、断电自启、不用管电池和杀后台，功耗十几瓦。

大多数聊天机器人解决「怎么回」，这里解决「**该不该说、说多少、说完怎么解释**」：

| 设计 | 一句话 | 怎么验证 |
|---|---|---|
| 花钱决定说话 | 峰价只在被 @ 时开口，谷价才允许按概率接话 | `!why` |
| 决策可回放 | 每条判断带原因、峰谷、档位、成本 | `!why 20`、仪表盘时间轴 |
| 隐私单向门 | 私聊记忆永不进群；群里的事私聊能知道 | 群里问私事试试 |
| 主动性有闸门 | 静默 / 追问 / 旧事三类候选，受上限和预算约束 | `!drive` |

**它不是**：不是模型、不是框架、不是 SaaS。识图、语音、ASR、模型都是可替换的上游（见 [THIRD-PARTY.md](THIRD-PARTY.md)）。

**状态**：alpha，一个人验证过，接口可能变（见 [STATUS.md](STATUS.md)）。

## 为什么开源，定位是什么

自建主机方向的现成项目太少，于是自己做一遍。它的定位不是产品，是一个**可检索的参考实现**：

- 有同样想法的人可以照着走一遍：[docs/DESIGN.md](docs/DESIGN.md) 把四个设计写成「问题 → 规则 → 证据 → 取舍」
- 也可以把整个目录丢给 AI，让它按 [AGENTS.md](AGENTS.md) 的契约装起来

核心代码**不 import 任何协议库或模型 SDK**，适配层全在 `src/adapters/`：

```
QQ ⇄ NapCat(OneBot v11) ⇄ tidepool ── 策略层（该不该说 / 记什么 / 给谁看）
                         ├─ 大模型（可换）
                         ├─ 识图（可换 / 可关）
                         ├─ 语音（可换 / 可关）
                         └─ 仪表盘 + 全屏 kiosk
```

## 三分钟安装（文件包）

```bash
tar xf tidepool-*.tar.gz && cd tidepool-0.1.0
scripts/setup.sh        # 填：她的名字、主人 QQ、机器人 QQ、群、NapCat token、模型 key
scripts/install.sh      # 依赖 → 构建 → 安装 systemd → 自检
```

需要先有一个 NapCat 容器（QQ 登录），步骤见 [docs/INSTALL.md](docs/INSTALL.md)。

- 这个包是**白纸**的：没有记忆、没有聊天记录、没有密钥、没有别人的 QQ 号
- 别人要重新打包：`scripts/package.sh` → `release/tidepool-<version>.tar.gz`（规则见 [docs/PACKAGING.md](docs/PACKAGING.md)）

## 打包给别人

`scripts/package.sh` 生成白纸包（无数据/密钥/个人号），规则见 [docs/PACKAGING.md](docs/PACKAGING.md)。

## 目录

```
contracts/         JSON Schema（版本化，数据契约的唯一定义）
src/core/          领域对象与纯策略（零 I/O）
src/ports/         5 个端口接口
src/adapters/      mock / fake / json 实现（真实适配器留空位）
src/app/           装配层
src/cli/           replay / probe
tests/             单元测试 + 回放夹具
docs/adr/          每个不可逆决策的记录
```

## 快速开始

```bash
npm install
npm test                          # 编译 + 全部单测
node dist/src/cli/probe.js        # 机器能力与成本估算
node dist/src/cli/replay.js tests/fixtures/private.json   # 离线回放一次对话
node dist/src/cli/import-surfcore.js <memory-card.json> data/memory.json  # 导入旧记忆
node dist/src/cli/weekly.js       # 生成一份周报（data/reports/）
```

`replay` 不需要 QQ、不需要模型、不需要网络——这就是底盘的意义。

## 策略引擎

每条消息先过 `PolicyEngine.decide()`，再决定要不要花钱。价格窗口是配置，不是代码：

| 场景 | 决策 |
|---|---|
| 群聊没被 @、也没叫她（峰价） | **沉默（0 token）** |
| 群聊被 @ / 叫她 | 任何时段都回 |
| 群聊被叫后 60 秒内（主人接着说） | 必回（`owner-followup`），不再掷骰子 |
| 群聊被叫后 60 秒内（别人说） | 45% 概率跟话题；60 秒没人说话就停 |
| 群聊没被叫（谷底） | 12% 概率主动接话，预算随价格放大 |
| 深夜静默时段 | 非 @ 一律沉默（优先于谷底） |
| 主人私聊提问 | strong 档 |
| 主人 `!` 命令（L3） | strong 档，**超预算仍放行** |
| 每日预算耗尽 | L0/L2 沉默，L3 例外；私聊主人提醒一次 |

同一会话有最小间隔 + 每小时上限；所有决策都带 `reason` 和当时的峰谷/倍率，周报可归因。

**决策可回放**：主人私聊 `!why` 能看到最近几次「为什么说 / 为什么不说」（含峰价、跟话窗口、随机没命中等原因），仪表盘有「决策时间轴」（点气泡看当时的峰谷/档位/成本），事件表的原因也翻成了中文。这是「花钱买时间」这条策略最直接的证据。

## 上下文

每轮喂给模型的是：稳定人格前缀 + 记忆卡 + **真实时间**（`12月1日周二 18:10`）+ **群里最近的消息** + 当前这句。

- 群聊不看「问答对」历史，看一份滚动记录：所有群消息都记（含她没回应的、她自己发的），最近 24 条、45 分钟内有效；被 @ 时能接上前面几个人在聊什么。
- 时间给到分钟：她答「几点了」不用打太极。
- 群消息带 `senderName`（群名片/昵称），记录里是「18:09 蓝旗金枪鱼：几点了」而不是 QQ 号。
- 短期记录落盘在 `data/recent/<会话>.json`：部署/重启之后还接得上刚才的话；主动搭话（proactive）也会写进去，她记得那是自己说的。
- 单实例锁 `data/tidepool.pid`：两个进程同时连 NapCat 会让每条消息回两遍，第二个进程现在直接退出。
- 同一条消息重复投递（重连/重推）按 `message_id` 去重，不会回两遍、记两遍账。
- 窗口可配：`context.recentLimit`（默认 24 条）、`context.recentTtlMinutes`（默认 45 分钟）。

## 分层与装配

- `src/core/` 纯领域（类型/时钟/策略常量），不放 IO；已知例外：`ids.ts`（crypto）、`file-lock.ts`（跨进程锁）。
- `src/ports/` 端口接口，`src/adapters/` 实现；**adapters 不得反向依赖 app**。
- `src/app/agent.ts` 只做编排：策略分派、记账、去重、短期记录；具体动作在 `enrich.ts`（识图/语音/B站）、`deliver.ts`（分段/表情/音箱）、`memory-write.ts`（长期记忆判定）、`do-task.ts`（`!do`）。
- `src/app/ops.ts` 只做解析与分派，命令实现在 `src/app/ops/*`（system/memory/reminders/interests/proposals/voice/content），一个领域一个文件。
- `src/app/bootstrap.ts` 是唯一装配点：模型、存储、事件、策略、上下文、人格、短期记录都在这里建。CLI 和主进程都用它，不要自己 `new` 适配器（`src/cli/replay.ts` 是回放夹具的例外）。
- NapCat 的 `access_token` 只在 `src/adapters/onebot/endpoint.ts` 拼一次，主连接、发消息、健康探针、仪表盘都用它。
- 以上规则由 `tests/architecture.test.ts` 守着：违反会直接在测试里挂掉。

## 配置与安装

- 所有输入（主人/管理员/群/模型/识图/语音/ASR/B站/网络/路径）都在 [`docs/CONFIG.md`](docs/CONFIG.md)，优先级：环境变量 > `config/tidepool.json` > 默认
- 从零安装：[`docs/INSTALL.md`](docs/INSTALL.md)；一键脚本 `scripts/install.sh`（幂等），自检 `scripts/doctor.sh`
- 配置自检：`npm run config:check`（脱敏输出 + error/warn）

## 并发与吞吐

- 每个会话一条队列：**同会话保序，不同会话并行**（默认最多 2 个在跑），一张图识别十几秒也不会把别的会话堵死。
- 存储层带 mtime/size 缓存：每条消息不再全量解析几百 KB 的记忆文件；写操作串行，不会互相覆盖。
- 仪表盘 `/api/summary` 用 SWR + 分层缓存（稳态 ~2ms，`?fresh=1` 强制重算）；`dayKey`/`hourInZone` 复用 Intl formatter，汇总 1000 条事件从 120ms 降到 ~12ms。
- 单实例锁 `data/tidepool.pid`；重复启动会直接退出，避免一条消息回两遍、花两遍钱。

## 契约版本

| 契约 | 版本 | 说明 |
|---|---|---|
| `Message` | 1 | 通道无关的消息信封 |
| `MemoryRecord` | 1 | 带权重、出处、状态 |
| `Capability` | 1 | L0 群聊 / L1 只读 / L2 轻改 / L3 高危 |

任何结构变化必须 `v+1` 并提供迁移器（见 ADR-0002）。

## 状态

| 模块 | 状态 |
|---|---|
| 契约 / 端口 / 底盘 | ✅ M0 |
| 记忆导入（600 条） | ✅ |
| 成本路由 + 记账 | ✅ |
| 人格双模式 + 记忆排序 | ✅ |
| 周报生成 | ✅ |
| OneBot v11 适配器 | ✅ 已接 NapCat |
| 联网搜索（Bing 摘要） | ✅ |
| systemd 定时器 / 一键安装 | ⬜ 下一步 |

接真实 QQ 需要：NapCat 起在 `ws://127.0.0.1:3001`，然后把 `OneBotTransport` 接进 `Agent`。

## QQ 私聊指令（仅主人）

| 指令 | 作用 |
|---|---|
| `!status` | 服务与 NapCat 容器状态 |
| `!do <任务>` | 自主执行（工具循环，8 步内） |
| `!dev <话>` | 让她转给 DSH 开发代理，QQ 回复 |
| `!remind 明天 9:00 交电费` | 到点 QQ 提醒，提前 10 分钟再提醒一次 |
| `!reminders` / `!unremind <id>` | 查看 / 取消提醒 |
| `!meme [标签]` | 发一张库存表情包 |
| `!memes` | 表情包数量/标签/平均兴趣 |
| `!denied` | 最近被审计拒绝的操作 |
| `!report [天数]` | 今日或近 N 天的轮次、成本、token、沉默、主动搭话、记忆条数 |
| `!net` | 当前 SSID、IP、外网是否 204、其他网络是否放行 |
| `!diag` | 服务状态 + OneBot 3001 连接数 |
| `!memory <关键词>` | 检索记忆前 5 条（按权重+时间+关键词排序） |
| `!remember <内容>` | 手动写入一条 fact 记忆（权重 0.8） |
| `!forget <关键词>` | 归档权重最高的一条匹配记忆 |
| `!stats` | 记忆条数、类型分布、平均权重 |
| `!quote` | 随机回忆一条记忆 |
| `!restart <服务>` | 重启白名单服务 |
| `!logs <服务> [行数]` | 查看白名单服务日志 |

指令不经过模型，不消耗 token；服务白名单固定，禁止拼接任意命令。


## 识图

QQ 收到图片时会先走 `VisionPort`：

- `ollama`：本地 VLM（默认 `moondream`），能描述照片内容；失败自动回落 OCR
- `ocr`：本地 tesseract（`chi_sim+eng`），适合截图/文档
- `off`：关闭

配置：`config.vision = { provider, model, baseUrl }`。
依赖：`tesseract-ocr` + `tesseract-ocr-chi-sim`；用 VLM 时另需 Ollama 与 `ollama pull moondream`。


## 仪表盘

```bash
node dist/src/cli/dashboard.js        # 监听 http://127.0.0.1:8090
```

- 只读单页：今日花费/预算、回复与沉默、近 24 小时活动、最近事件、记忆、B 站主动推送、定时任务、审计拒绝、开发信箱、健康巡检。
- 只监听本机回环（`127.0.0.1`），不往局域网暴露；页面里的数据来自 `data/*.jsonl`、`data/memory.json`、`systemctl list-timers`、`ss`，不读 `.env`、不读模型 key。
- 前端零依赖、内联 CSS/JS，5 秒自动刷新；接口只有 `GET /` 和 `GET /api/summary`。
- 常驻服务：`tidepool-dashboard.service`（端口 8090，重启自动拉起）。

### 主机屏幕（kiosk）

- 主机 HDMI 接一块 1080×2160 竖屏；`tidepool-kiosk.service` 用 `sway` 把输出转 90° 当横屏（逻辑 2160×1080），再用 WebKitGTK 全屏显示仪表盘，开机自启。
- kiosk 版式（`?kiosk=1`）：整屏铺满的三行网格——统计 / 沉默原因 / 24 小时 / 最近事件 / 记忆 / 服务；顶部状态条显示健康、B 站今日推送、定时任务数、QQ 连接。
- 右侧「伙伴小屋」：立绘满铺 + 顶部页签（小屋/**聊天**/交代/她）+ 底部玻璃浮层（快捷数据 + 发消息）；「聊天」页签就是 QQ 私聊流；名字旁只有在线绿点，不显示状态文字，也没有问候语。整页共用一套深色底与细线卡片，右侧不再是一块独立边框的「卡片」。
  - **小屋**：立绘（可换）、快捷数据、发消息；发送时头顶先冒「…」，之后她的**每一条**回复按顺序冒气泡（每条 6 秒，队列播放），字号放大到 0.62em；
  - **记忆**：QQ 私聊实时画面（NapCat 同一份 20 条内存），点 🔍 可搜 `data/memory.json`；
  - **交代**：你交代给她的事（存成 `kind=task` 的记忆，可以「记下 / 完成」），下面附最近 10 条转给开发的事；
  - **她**：模型、视觉、记忆、预算、白名单群、主机、健康；
  - 右上角 💬 进入聊天页（NapCat 私聊历史，实时刷新，内存里只留最近 20 条，不落盘）。
- 后端接口：`GET /api/summary`、`GET /api/companion`、`GET /api/memory?q=`、`GET /api/tasks`、`POST /api/tasks`、`POST /api/tasks/done`、`GET /api/inbox`、`POST /api/chat`。
- 安全：仪表盘（8090）与面板注入口（3111）都只绑 `127.0.0.1`；服务端校验 Host/Origin（防 DNS rebinding 与跨站 POST），CSP 带 `frame-ancestors 'none'`；注入口额外要求 `data/panel-token`（600 权限）里的 token；上传按文件魔数校验并用 ffmpeg 归一化（长边 ≤1600，GIF 保留），面板发消息限流 8 次/分钟。
- NapCat 的 OneBot WS 已加 token（`config/tidepool.json` 的 `transport.accessToken` 与 `qq/napcat/config/onebot11_*.json` 一致），tidepool 和仪表盘都带 `?access_token=` 连接。
- `data/memory.json` 的读-改-写加了跨进程文件锁（`src/core/file-lock.ts`），tidepool 和面板同时写不会互相覆盖。
- kiosk 闲置 180 秒会自动加一层模糊遮罩（「点一下继续」，`?blur=秒数` 可调），在 DPMS 关屏前先挡住内容。
- `tidepool-dashboard.service` 加了 systemd 沙箱：`NoNewPrivileges`、`PrivateTmp`、`ProtectSystem=full`、`ProtectHome=read-only` + 只放开 data/assets 可写。
- 面板发消息的正确语义：`POST /api/chat` 把文字注入 tidepool 的 `127.0.0.1:3111/say`，**当作主人私聊**走正常策略/记账/记忆，她再用 QQ 回复；不会冒用她的号把「你说的话」发给你。
- 「交代」写进 `data/memory.json`（`kind: task`、权重 0.8、`dashboard:task`），她聊天时也能检索到；「完成」是归档该条记忆。
- 默认角色图 `assets/companion/fishy.webp`：用户最初提供的 Q 版鲸鱼娘贴纸，去白底后 900×900 WebP（97 KB）；网页/面板「🖼」和 QQ `!换图` 都可以随时替换。
- 换图：面板右上「🖼」选图上传，或 QQ 里发图 + `!换图`（png/jpeg/webp/gif，8MB 内）；存到 `assets/companion/custom.<ext>`，元数据 `upload.json`，默认图不被覆盖，`/api/asset` 可读写。
- 字号开关：右上角「字号」按钮在 **M / L / XL** 间循环（默认 XL：正文 37px、统计数字 78px），选择记在 localStorage；也可用 `?size=m|l|xl` 临时指定。
- B 站详情、健康明细、定时任务、审计、开发信箱只在网页版显示，屏幕版收进顶部状态条。
- 空闲 300 秒自动 DPMS 关屏，触摸屏/键鼠一碰就亮；要改时长改 unit 里的 `KIOSK_IDLE_SECONDS`。
- 依赖：`sway`、`swayidle`、`gir1.2-gtk-3.0`、`gir1.2-webkit2-4.1`、`fonts-noto-cjk`（没有中文字体时页面全是方框）。
- 截图排障：`XDG_RUNTIME_DIR=/run/user/1000 WAYLAND_DISPLAY=wayland-1 grim /tmp/shot.png`。
- 启动 kiosk 会接管 tty1（停掉 tty1 上的文字登录）；如果画面上下颠倒，把 `deploy/sway-kiosk.conf` 里的 `transform 90` 改成 `270`。

## 仪表盘设置（⚙）

- **身份**：主人 QQ、管理员 QQ、群白名单，保存后经 root 小助手重启 tidepool 生效。
- **模型/视觉**：baseURL、模型名、API Key（留空不改）、每日预算；视觉服务地址与模型名。
- **QQ 登录**：一键打开 NapCat 登录页（带 token，优先用局域网 IP，手机扫码），掉登录时用。
- **QQ 桥**：WebSocket 地址、token（留空不改）、测试连接、重连；保存同样走重启。
- **WiFi**：当前 SSID、可选网络、点击切换；优先 `家里WiFi`、备用 `备用热点`（写 `data/wifi.json`）。
- **蓝牙**：扫描 8 秒、列出设备、连接。
- **音量**：0–100 滑杆，直接调本机 sink；sway 里也绑了键盘音量键。
- 所有写操作走 `data/admin-request.json` → `tidepool-admin.path` → root 的 `scripts/admin-helper.sh`，dashboard 本身保持在 systemd 沙箱里。

## WiFi 优先级与自愈

- `tidepool-wifi-failover.timer` 每 2 分钟检查：有网不动；没网时按 家里WiFi → 备用热点 顺序切换。wpa 里 家里WiFi 优先级 10、备用热点 5。
- `tidepool-net-heal.timer` 每 3 分钟检查 3001 与 tidepool，掉了自动拉起。
- NapCat WebUI 已设 `autoLoginAccount=1000000002`，重启后自动快速登录。

## 分层记忆（各群独立 + 总记忆互通）

- 每个群一个文件：`data/memory/groups/<chatId>.json`，存她在群里回应过的消息（episode）。
- 总记忆：`data/memory.json`，放私聊、`!remember`、联网摄入，以及从群里提升上来的 `fact`/`preference`（id 带 `shared_` 前缀）。
- 读：总记忆 ∪ **所有群**（各群互通，A 群聊过的事在 B 群也能被召回）；写：群消息进本群文件，事实/偏好再抬一份进总记忆。
- 私聊记忆自动打 `private` 标签，只在主人私聊里可见，不跨群；要手动把某条群记忆设为不跨群，用 `!私密 <关键词>`，恢复用 `!公开 <关键词>`。
- `tidepool-consolidate` 每晚把群文件裁到 800 条（总记忆 3000 条）。

## 总记忆压缩

- `tidepool-memory-compress.timer` 每天 04:30 跑一次：把零散的长 `fact`/`episode` 按批（16 条）交给模型压成不超过 8 条短事实（每条 ≤60 字），原文归档（`status=archived`，保留可追溯），压缩结果打 `compressed` 标签、权重 0.55。
- 不动主人偏好（`preference`）、任务（`task`）和高权重（≥0.85）记忆；单次最多 6 批，防止烧预算。
- 先看效果：`node dist/src/cli/memory-compress.js --dry-run`；手动跑：`set -a; . ./.env; set +a; node dist/src/cli/memory-compress.js`。

## 定时联网摄入

- `tidepool-web-ingest.timer` 每天 08:15/14:15/20:15 按 `data/interests.json` 的兴趣词搜 3 组关键词，每组取 3 条摘要写进总记忆（`source=web-ingest`，按标题去重），不调用模型、零 token。
- 手动跑一次：`set -a; . ./.env; set +a; node dist/src/cli/web-ingest.js`

## 群聊上下文与黑话

- 每个会话保留最近 **32 条**消息（45 分钟 TTL），群里她没回应的消息也记，落盘在 `data/recent/`，被叫时作为 `[群聊近况]` 放进上下文（预算 1600 字、单行 90 字）。
- 群聊附加行为提示：先看近况再开口，能接就接，同一个词最多问一次，不连续追问「啥意思/啥玩意」，接不上就短句带过或沉默。
- 群黑话：`data/glossary.json`（初始 21 条从旧机器 `slang.json` 带含义的条目导入）。主人可以教：`!黑话 嘎啦嘛 = 一个游戏`，查：`!黑话 嘎啦嘛`，列表：`!黑话`。命中的词条会自动拼进上下文。

## 查资料

- `!search <关键词>`（或 `!查`）：抓 Bing 结果页，回前 3 条标题/链接/摘要；不过模型，不花 token。
- `!do 查一下……`：走自主循环，用 `search` 工具查完再组织语言回答。
- **只有主人能发起**：`!` 指令只对主人生效；凌晨 04:00 的自维护任务用 `MAINTENANCE_TOOLS`（`src/autonomy/tools.ts`），工具集里没有 `search`，模型连定义都看不到，强行调用会被拒并写审计。
- 只读搜索结果摘要，不打开结果页（结果页域名不在 `fetch` 白名单里）。
- 实现：`src/adapters/web-search.ts`（10 分钟缓存、Bing 跳转链接自动还原）。Bing 抓取偶尔会限流，返回空时换个说法或稍后再试。

## 自主性（受限）

- **章程**：只读写工作区与私有数据；不碰 `.env`、`config/tidepool.json`、QQ 数据、记忆库、`~/.ssh`；系统安全配置一律先问主人。
- **工具**：读/写/列目录、argv 白名单命令、服务重启、域名白名单抓取；每次调用写 `data/audit.jsonl`。
- **循环**：`!do <任务>` 先回执再执行，最多 8 步、¥0.05 封顶。
- **中转**：`!dev <话>` 写入 `data/dev-inbox.jsonl`，每分钟由 systemd 调 `dsh headless`，回复经 QQ 发回。
- **自维护**：每晚 04:00 巡检、低风险修复、QQ 汇报；`scripts/self-deploy.sh` 提供测试→重启→健康检查→失败回滚。
- **临时自检**：16:00–21:00 每小时一次，22:00 自动停。

## 表情包

- 图片先粗筛（大小/尺寸/比例），再按「好笑 / 反差 / 接话」打分，过阈值（默认 0.55）才识图入库。
- 群聊低分图不调识图、不调模型；私聊仍识图但低分不入库。
- 入库带「情绪/场景/梗」标签；回复时只选标签匹配的库存，避免乱发。
- 库文件 `data/stickers.json`（不进 git）。

## 22:00 报告

`tidepool-evening-report.timer` 会在 22:00 把测试、服务、QQ、表情包、审计失败数发到主人 QQ，并写 `data/reports/evening-2026-12-01.md`。


## 兴趣与主动找你

- `!like 科技` / `!dislike 八卦` / `!interests`：设置她“喜欢看什么”。
- 每天 10:30、19:30 检查 B 站热门/排行榜；不登录、不带 cookie、不下载视频。
- 选中后用这个群友口吻私聊你，附视频链接，并写一条记忆；你回她时能接着聊。
- 每天最多 2 次，间隔至少 4 小时，静默时段不打扰；没匹配到就不发。
- 目前只读标题/分区/简介/播放量，不读视频画面；搜索接口有风控，所以用热门/排行榜做源。
- 以后接 RSS、播客、其他软件：实现 `ContentSource` 接口即可（`src/interest/types.ts`）。


## 备份、记忆合并与提醒

- **备份**：每天 03:00 打包 `.env`、配置、记忆、表情包、兴趣、提醒、提案到 `~/backups/tidepool`，保留 7 天，600 权限；`scripts/restore-backup.sh <archive> --apply` 恢复。
- **记忆合并**：每周日 03:30 把未合并的 episode 提炼成 fact/preference，权重 0.7，不删除原记忆；顺带裁剪到 3000 条（先丢权重 <0.05 的，再裁最弱的）；`node dist/src/cli/consolidate.js --dry-run` 可预览。
- **记忆写入**：只记主人的私聊；太短的寒暄（<4 字、纯标点/表情）不占记忆位；检索只捞权重 ≥0.1 的候选。
- **事件日志**：`data/events.jsonl` 只留最近 30 天，更早的按 `data/events-archive/YYYY-MM.jsonl` 归档（每天 04:00 自维护时做）。
- **提醒**：`!remind` 支持相对时间、明天/后天、周几、绝对时间；每分钟本地检查，不调模型；支持提前 10 分钟二次提醒。
