# Tidepool（潮池）

> 给 AI 一个群友的分寸感。

> ⚠️ **现在还不稳定。** v0.x 期间配置键、事件字段、目录结构都可能变，不承诺向后兼容；一个人维护，接口随时会动。别把它当生产工具，也别拿它挂重要账号——QQ 侧的风控后果请自己评估。

**一句话**：一个会判断「该不该说、说多少、说完怎么解释」的 QQ 群友。
通道和身体是同一套治理下的**实验性延伸**——先判断，再开口/动手，全程可解释。

大三时自用的项目，做了一段时间。本来想打包发给网友，但目录里有自己的记忆、配置和聊天记录，没法直接给；干脆把隐私清干净，开源出来。

**它最实际的用法**：闲鱼几百块收一台小主机（N100 这类就够），装 Linux Server，24 小时专机专用，养一只自己的群友——比拿安卓手机部署省心：systemd 托管、断电自启、不用管电池和杀后台，功耗十几瓦。

大多数聊天机器人解决「怎么回」，这里解决「**该不该说、说多少、说完怎么解释**」：

| 设计 | 一句话 | 怎么验证 |
|---|---|---|
| 花钱决定说话 | 峰价只在被 @ 时开口，谷价才允许按概率接话 | `!why` |
| 决策可回放 | 每条判断带原因、峰谷、档位、成本 | `!why 20`、仪表盘时间轴 |
| 隐私单向门 | 私聊记忆永不进群；群里的事私聊能知道 | 群里问私事试试 |
| 主动性有闸门 | 静默 / 追问 / 旧事三类候选，受上限和预算约束 | `!drive` |

**它不是**：不是模型、不是框架、不是 SaaS。识图、语音、ASR、模型都是可替换的上游（见 [THIRD-PARTY.md](THIRD-PARTY.md)）。

**状态**：v0.6.0，alpha。**这一版加了需求档位路由、远程终端和更稳的 QQ 链路**；判断层的基础（Decision、评测、关系/场合、文档）在 v0.5.0。下一站才是稳定承诺 [v1.0.0](docs/ROADMAP-v1.md)。**实验性**：Telegram 通道、身体/仿真接口；主线仍是 QQ 群友。一个人验证过，只在自家硬件上跑过；接口和配置都还会变（见 [STATUS.md](STATUS.md)）。

## 为什么开源，定位是什么

自建主机方向的现成项目太少，于是自己做一遍。它的定位不是产品，是一个**可检索的参考实现**：

- 有同样想法的人可以照着走一遍：[docs/DESIGN.md](docs/DESIGN.md) 把四个设计写成「问题 → 规则 → 证据 → 取舍」；判断模型见 [docs/DECISION.md](docs/DECISION.md)；时间语义（时段 / 限流窗口 / 微时序 / 运维带）集中在 [docs/TIME.md](docs/TIME.md)
- 也可以把整个目录丢给 AI，让它按 [AGENTS.md](AGENTS.md) 的契约装起来

QQ 协议端也可以换（NapCat / SnowLuma / LLOneBot），见 [docs/QQ-BACKEND.md](docs/QQ-BACKEND.md)；风控边界与降险策略见 [docs/QQ-RISK.md](docs/QQ-RISK.md)。

核心代码**不 import 任何协议库或模型 SDK**，适配层全在 `src/adapters/`：

```
QQ       ⇄ NapCat(OneBot v11) ─┐
Telegram ⇄ Bot API（可选）        ┴⇄ tidepool ── 策略层（该不该说 / 记什么 / 给谁看）
                                   ├─ 大模型（可换）
                                   ├─ 识图（可换 / 可关）
                                   ├─ 语音（可换 / 可关）
                                   ├─ 身体接口（BodyPort，模拟体已实现）
                                   └─ 仪表盘 + 全屏 kiosk
```

## 通道（多平台）

行为层只认 `TransportPort`，换平台 = 换适配器：

| 通道 | 状态 |
|---|---|
| QQ（OneBot v11 / NapCat） | 默认，验证过 |
| Telegram | 可选，默认关，**实验性 / 没在真实环境验证过** |
| 其它（微信 / 飞书 / Discord） | 只有接口，没有适配器 |

多条通道用 `MultiplexTransport` 挂在同一个 Agent 上：入站标来源，出站按 `channel` 回原平台。加新平台的三步见 [docs/CHANNELS.md](docs/CHANNELS.md)。

## 适合谁，不适合谁

**文档比代码"重"是有意的。** README 加 `docs/` 三十多 KB，覆盖设计、时间语义、恢复流程、外接设备。好处是想抄思路的人能照着走；代价是读起来累，而且文档和实现偶尔会脱节（版本号、根目录 `INSTALL.md` 和 `docs/INSTALL.md` 并存）。这说明它的定位是**写给人看的参考实现**，不是给人用的软件。

**适合：**

- 想在旧小主机上养一个"有分寸的群友"的折腾型玩家
- 想做决策层 / 策略引擎的开发者——策略分层和决策回放可以直接抄
- 给 agent 加"身体"、往机器人方向走的人——`BodyPort` 是个干净的起点

**不适合：**

- 想要开箱即用、长期稳定在线、当生产力工具的人
- 不能接受 QQ 账号风控的人
- 需要多平台同时在线的人——默认只有 OneBot v11，Telegram 是可选项，微信 / 飞书 / Discord 还没有适配器；接口留好了（见 [docs/CHANNELS.md](docs/CHANNELS.md)），但得自己写。多平台代码是新的，**没在真实环境验证过**

## 时段、积压与自主性

- **时段表**（`config.schedule`）：07:30–23:30 在线；09:30–12:00 / 14:00–17:30 是上班档（极短、群里只回 @）；午休和晚间用强档；23:30 后离线
- **下班回你**：上班档收到需要动脑的问题，先回一句「下班回你」（文案池轮换），存进 `data/defer.jsonl`
- **积压消化**：18:00–22:59 每 10 分钟看一次 `tidepool-defer-worker`，有积压就回一条（间隔 20–180 秒，每档最多 3 条，档位按 18 点 / 19:30 / 22 点切换）
- **她记着的事**：私聊结束后偶尔抽一条「以后要问的」存 `data/intents.jsonl`，到点由主动搭话触发；`!intents` 可查可删
- **早上复盘**：08:15 一条私聊，交代昨天没回完的、今天记着的事
- **成本**：账本按真实时段价格记（谷价半价），模型分 fast / strong 两档，只有需要动脑的私聊才用强档

### 拟人化细节

- 首条回复延迟：60% 5–30 秒、30% 30–180 秒、10% 3–15 分钟；群里没被叫更慢
- **主人对话**：冷启动 1.2–3 秒，进入对话后 0.8–1.5 秒一条，分条间隔 2.5–4.5 秒（快，但不像粘贴）
- 偶尔故意漏回（私聊 4%、群被叫 5%），像人没看到；**漏了就漏了，不补「刚看到」**——先装没看见再承认看见，反而刻意
- 长回复分条，间隔 1–4 秒，偶尔停 2–3 秒；打字延迟按字数、封顶 12 秒
- 限频：全局 2 条/分钟、私聊间隔 40–240 秒、群聊 180–600 秒、每日 300 条、每群每小时 12 条、私聊每小时 40 条
- 相同文本 7 天内不重复；图片/链接每 20 条最多 1 个
- 每天随机两段 20–50 分钟的「人不在」空档，群里这期间不回（`schedule.microOffline`）
- 发送连续失败会熔断退避（5/15/60 分钟）；NapCat 镜像锁定版本（见 `deploy/napcat-image.txt`），换镜像等于换设备
- 主人私聊不打折：上班档不攒问题、不漏回、长度不压到极短（`schedule.defer.applyToOwner` 默认关）
- 额外管理员私聊走独立人格（`visitor.md`），看不到主人私密记忆
- 主人私聊有加急通道（绕过软限流），但保留硬上限：每分钟 8 条、每小时 120 条、每日 600 条
- 仪表盘「风控状态」：暂停状态、今日发送、近 1 小时重连、失败冷却
- **正在输入**：私聊里开始打字时会出现「正在输入…」，只在打字阶段亮（>400ms），发送前取消
- **在线状态跟作息**：睡觉隐身、上班离开、其余在线；10 分钟防抖，风控标记期间不切换
- **会被打断**：你连着发两条，她正在回的那条会停手（记 `superseded`），不会自说自话

## 手机访问（Tailscale）

手机连上 Tailscale 后，打开仪表盘 `http://tailnet.example.ts.net:8090`。右上角 **D** 按钮指向**同一个** `dsh web` 进程：

- 本机 / 屏幕：`http://127.0.0.1:39349/?token=…`
- 手机：`https://tailnet.example.ts.net:8443/?token=…`（`tailscale serve` 反代同一个 39349）

两边进的是同一份会话，不会再出现「当前会话已被占用，可能是其他正在运行的 DSH…」——那条提示只会在两个 `dsh web` 进程同时抢同一个 `session.lock` 时出现，所以也不要再手动起第二份。

```bash
sudo tailscale up --ssh --hostname 本机
sudo tailscale serve --bg --http=8090 8090
sudo tailscale serve --bg --https=8443 http://127.0.0.1:39349   # D 按钮的手机入口
```

手机装 Tailscale、登录同一账号后：

- 仪表盘：`http://tailnet.example.ts.net:8090`（或 `http://100.x.y.z:8090`）
- SSH：`ssh <user>@100.x.y.z`（Tailscale SSH，免密钥）

如果手机和树莓派在同一个热点/局域网，也可以直接开：

- 仪表盘：`http://<树莓派局域网IP>:8090`（需要 `TIDEPOOL_DASHBOARD_BIND=0.0.0.0` + 防火墙只放行该网段）

Play 商店区域受限时，Tailscale 官方 APK 可从 GitHub Releases 下载（`tailscale-android-universal-*.apk`），国内可用 `gh-proxy.com` 前缀加速。Android 同时只能开一个 VPN，用 Tailscale 时先关掉其他代理。

仪表盘默认只监听 127.0.0.1；Tailnet 域名（`*.ts.net`、`100.x`、本机名）会被放行，公网域名仍拒绝（防 DNS rebinding）。

## 账号风控暂停 / 恢复

完整步骤见 [docs/RECOVERY.md](docs/RECOVERY.md)。

风控期先停登录，别让自愈脚本反复拉起来：

```bash
sudo bash scripts/pause-qq.sh    # 停 tidepool + napcat，关掉所有发 QQ 的定时器（仪表盘保留）
sudo bash scripts/resume-qq.sh   # 恢复服务；仍需扫码登录
```

暂停期间 `data/login-paused` 会让 net-heal 直接退出。恢复后扫码登录，再等 10 分钟无掉线，暂停标记会自动解除。

## 单机试聊（不经过 QQ）

用同一套人格、记忆和上下文，直接在终端里聊：

```bash
npm run chat -- "今天有点累，不想上班"
npm run chat -- "那你说我该摸到几点"   # 会带上刚才的上下文
npm run chat -- --reset                 # 清空本地记录
```

本地短期对话存在 `data/local-chat.json`；**长期记忆和 QQ 共用**：读总记忆 + 各群记忆，聊过的内容会写进总记忆，所以 QQ 侧也能检索到。仪表盘「聊天」页也有「本地试聊（不经过 QQ）」勾选框，走的是同一套规则。

试聊和主人私聊都支持联网搜索：说「搜一下 xxx / 帮我查一下 xxx / 搜索：xxx」会先抓 Bing 前 3 条结果再回答（6 秒超时，搜不到就照常聊）。

## 身体接口（机器人方向，实验性）

`BodyPort` 把「行为层」和「身体」分开：脑子只发意图，电机闭环和急停留在 MCU。

- `src/ports/body.ts`：契约（`hello` 报能力、`ack` 可否决、事件流报遥测 / 感知 / 故障）
- `src/adapters/body-mock.ts`：模拟体，会积分位姿、耗电、撞墙
- `src/adapters/body-ws.ts`：地瓜派 / ROS 网关走这个
- `npm run robot -- mock 3`：握手、遥测、动作、否决的联调工具
- `src/app/body-governor.ts`：stop 永远放行、agent 需确认、遥控租约、限幅、次数上限
- 仪表盘 `/body`：遥控 + 一句话 + 实时俯视图
- `node dist/src/cli/body-sim.js --port 8765`：2D 仿真身体（零依赖 WS 网关）
- `npm run body:test`：前进/转向/撞墙/低电/感知/WS 场景测试

QQ 里主人可以直接：`!body status`、`!body 前进 30 厘米`、`!body 停`、`!body why`。

只在模拟体/仿真器上跑过，**没接过真实机器人**。

## 外接设备（ESP32）

仪表盘提供 `/api/device/*`：读状态、读最近消息、以主人身份发一句话。token 在 `data/device-token`。协议见 `docs/DEVICE.md`，示例固件在 `examples/esp32/tidepool_device.ino`。

```bash
TOKEN=$(cat data/device-token)
curl -H "x-device-token: $TOKEN" http://127.0.0.1:8090/api/device/status
```

## 网页终端

仪表盘右上角「▸_」按钮打开终端（只在 127.0.0.1 可用，需自定义请求头，15 秒超时 / 20KB 输出上限），适合没法直接上机器时排查问题：

```bash
systemctl status tidepool --no-pager
journalctl -u tidepool -n 50 --no-pager
```

## 蓝牙音箱

```bash
bluetoothctl scan on                 # 平板进配对模式
bluetoothctl pair <MAC>              # 两边确认配对码
bluetoothctl trust <MAC>
bluetoothctl connect <MAC>
pactl set-default-sink bluez_output.<MAC>.1
```

音频链路：ALSA `pulse` 设备 → PipeWire 默认 sink。把 `speaker.device` 设成 `pulse`，TTS 就会从蓝牙音箱出声（`speaker.enabled` 开关在设置页）。

## Night Maintenance & Cooldown（夜间冷却与自维护）

- 23:30–07:30 不发消息（时段表 offline）；热点在 23:00 就关掉，机器本来就没网，账号自然离线
- 07:45–08:30 才做重活：备份、记忆衰减/合并/压缩、健康报告、自学习复盘
- 07:55 清 docker 镜像、journal 只留 200MB、drop caches，给白天让内存
- 重启/重连后 40 分钟「潜水」：只读群消息，不接话（`schedule.wakeQuietMinutes`）
- 10 分钟内最多 12 条，突发连发会被 `burst-cap` 拦下

不每天登出的原因：退出再登录本身就是一次高风险事件（异地/新设备判定），
保持登录但静默比「晚上挂断、早上重登」更安全。这台机器夜里是**网络断了**，不是主动登出。

## 夜间静音

默认 **22:30–07:30** 自动把主机压到最低档，白天恢复；每 10 分钟校准一次（`tidepool-quiet.timer`）。

| 项 | 夜间 | 白天 |
|---|---|---|
| CPU | 封顶 1.4GHz（这颗 3700U 的最低 P-state）+ 关 boost | 2.3GHz + boost |
| GPU | `power_dpm_force_performance_level=low`（kiosk 是静态页，够用） | `auto` |

实测空载温度 **74°C → 40°C**（约 1 分钟），负载下也稳定在 1.4GHz / 40°C。
风扇由 EC 自己控制（这台机器没有 PWM 接口），所以「静音」是通过降低发热实现的。

手动：

```bash
sudo scripts/night-quiet.sh status   # 当前档位与温度
sudo scripts/night-quiet.sh on       # 立刻入夜
sudo scripts/night-quiet.sh off      # 立刻恢复
```

时间窗口和封顶频率可用环境变量改（在单元里加 `Environment=`）：
`QUIET_START` / `QUIET_END` / `QUIET_MAX_KHZ`。

## 三分钟安装（文件包）

```bash
tar xf tidepool-*.tar.gz && cd tidepool-0.6.0
scripts/setup.sh        # 填：她的名字、主人 QQ、机器人 QQ、群、NapCat token、模型 key
scripts/install.sh      # 依赖 → 构建 → 安装 systemd → 自检
```

需要先有一个 NapCat 容器（QQ 登录），步骤见 [docs/INSTALL.md](docs/INSTALL.md)。

- 这个包是**白纸**的：没有记忆、没有聊天记录、没有密钥、没有别人的 QQ 号
- 别人要重新打包：`scripts/package.sh` → `release/tidepool-<version>.tar.gz`（规则见 [docs/PACKAGING.md](docs/PACKAGING.md)）

## 回放与评测

判断层有合成场景评测：不联网、不花钱、不碰真实聊天记录。

```bash
npm run eval
```

场景与指标见 [docs/EVAL.md](docs/EVAL.md)。

## 发布与隐私（每次上传必读）

公开仓库和发布包里不允许出现真实账号、群号、昵称、姓名、主机、路径、密钥或聊天数据。

- 规则与检查清单：[PRIVACY.md](PRIVACY.md)
- 本机已安装 pre-push 钩子：`npm run privacy:install-hooks`
- 每次 push/打包前：`npm run privacy:check`
- 本机黑名单放 `.privacy-blacklist`（已忽略，不提交）；CI 用仓库 Secret `PRIVACY_BLACKLIST`

## 打包给别人

`scripts/package.sh` 生成白纸包（无数据/密钥/个人号），规则见 [docs/PACKAGING.md](docs/PACKAGING.md)。

## 目录

```
contracts/         JSON Schema（版本化，数据契约的唯一定义）
src/core/          领域对象与纯策略（零 I/O）
src/ports/         12 个端口接口（通道 / 模型 / 存储 / 识图 / 语音 / 身体…）
src/adapters/      OneBot、Telegram、模拟体、OpenAI、识图、语音…（真实实现）
src/app/           编排与装配
src/cli/           主程序之外的工具（回放、探针、周报、机器人联调…）
tests/             单元测试 + 回放夹具（477 个用例）
docs/              设计、时间、通道、风控、恢复、打包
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
- 群消息带 `senderName`（群名片/昵称），记录里是「18:09 群友：几点了」而不是 QQ 号。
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

- 每个会话一条队列：**同会话严格串行，不同会话并行**（上限 3）；私聊有保留通道，不受上限约束。一张图识别十几秒也不会把别的会话堵死。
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
| 契约 / 端口 / 底盘 | ✅ 稳定 |
| OneBot v11 + NapCat | ✅ 长期在跑 |
| 策略 / 记账 / 记忆 / 上下文 | ✅ 稳定 |
| systemd 定时器 / 一键安装 / 白纸打包 | ✅ 可用 |
| 仪表盘 + kiosk | ✅ 可用 |
| 多平台通道（Telegram） | ⚠️ 代码在，未在真实环境验证 |
| 身体接口（BodyPort） | ⚠️ 只有模拟体，未接硬件 |
| 文档 | ⚠️ 比实现慢半拍，见文末「已知未验证」 |

## QQ 私聊指令（仅主人）

| 指令 | 作用 |
|---|---|
| `!status` | 服务与 NapCat 容器状态 |
| `!diag` | 服务状态 + OneBot 3001 连接数 |
| `!why` / `!为什么` | 最近几次「为什么说 / 为什么不说」 |
| `!report [天数]` | 轮次、成本、token、沉默、主动搭话、记忆条数 |
| `!drive` | 主动搭话的候选与闸门状态 |
| `!do <任务>` | 自主执行（工具循环，8 步内，¥0.05 封顶） |
| `!dev <话>` | 转给开发代理，回复经 QQ 发回 |
| `!remind 明天 9:00 交电费` | 到点提醒，提前 10 分钟再提醒一次 |
| `!reminders` / `!unremind <id>` | 查看 / 取消提醒 |
| `!meme [标签]` / `!memes` | 发一张库存表情包 / 看库存 |
| `!memory <关键词>` | 检索记忆前 5 条 |
| `!remember <内容>` | 手动写入一条 fact 记忆 |
| `!forget <关键词>` | 归档权重最高的一条匹配记忆 |
| `!stats` / `!quote` | 记忆统计 / 随机回忆一条 |
| `!私密 <关键词>` / `!公开 <关键词>` | 群记忆是否跨群可见 |
| `!黑话 <词> = <意思>` / `!黑话 <词>` / `!黑话` | 教 / 查 / 列群黑话 |
| `!search <关键词>` / `!查` | 联网搜前 3 条，不过模型 |
| `!bili <关键词>` | B 站搜索 |
| `!like` / `!dislike` / `!interests` | 兴趣词管理 |
| `!换图` / `!setimg` | 换角色立绘（发图 + 指令） |
| `!speak <文字>` / `!voice` | 让她念一句 / 语音设置 |
| `!net` | 当前 SSID、IP、外网是否 204 |
| `!denied` | 最近被审计拒绝的操作 |
| `!proposals` | 待审提案 |
| `!intents` | 她记着要问的事 |
| `!restart <服务>` / `!logs <服务> [行数]` | 重启 / 看日志（白名单） |
| `!yes` / `!no` | 确认 / 拒绝待办 |
| `!help` | 指令列表 |

指令不经过模型，不消耗 token；服务白名单固定，禁止拼接任意命令。


## 识图

QQ 收到图片时会先走 `VisionPort`：

- `ollama`：本地 VLM（默认 `moondream`），能描述照片内容；失败自动回落 OCR
- `ocr`：本地 tesseract（`chi_sim+eng`），适合截图/文档
- `off`：关闭

配置：`config.vision = { provider, model, baseUrl }`。
依赖：`tesseract-ocr` + `tesseract-ocr-chi-sim`；用 VLM 时另需 Ollama 与 `ollama pull moondream`。


## 看视频（B 站）

发 B 站链接（BV 号 / 视频页 / b23.tv 短链）时会读：标题、作者、分区、时长、播放量、标签、简介前 300 字、热评前 5 条，以及**平台字幕**（有就取，优先 AI 中文字幕）。

几个事实：

- **画面不看**。没有字幕时只能聊标题和简介，不会假装看过正片。
- 匿名请求经常拿不到字幕列表（B 站要登录）。想稳定拿到，把浏览器里的 cookie 放到 `~/.dsh/bilibili/credentials.json`：

```json
{ "cookies": { "SESSDATA": "...", "bili_jct": "...", "buvid3": "..." } }
```

- 字幕接口时好时坏，代码会重试一次；仍为空才判定「没有字幕」。
- 注记里带 BV 号并明确写了「只对应这一条，不要和上文其它视频混」。这是提示词层约束，模型仍可能出错；遇到混淆直接说「你说的是哪一条」。

## 仪表盘

```bash
node dist/src/cli/dashboard.js        # 监听 http://127.0.0.1:8090
```

- 只读单页：今日花费/预算、回复与沉默、近 24 小时活动、最近事件、记忆、B 站主动推送、定时任务、审计拒绝、开发信箱、健康巡检。
- 只监听本机回环（`127.0.0.1`），不往局域网暴露；页面里的数据来自 `data/*.jsonl`、`data/memory.json`、`systemctl list-timers`、`ss`，不读 `.env`、不读模型 key。
- 前端零依赖、内联 CSS/JS，5 秒自动刷新；后端约 30 个接口（汇总、记忆、任务、聊天、设备、设置、二维码…），都在同一个 server 里。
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

- `tidepool-wifi-failover.timer` 每 2 分钟检查：有网不动；**连续 3 次没网**才切换，切完 10 分钟内不再动（滞回，避免把 QQ 反复踢下线）。
- `tidepool-net-heal.timer` 每 3 分钟检查 3001 与 tidepool，掉了自动拉起。
- 会花模型的定时任务（proactive / curiosity / github-scan）先探测 QQ 桥，离线直接跳过，不白花模型钱。
- NapCat WebUI 的 `autoLoginAccount` 设成你的机器人 QQ；重启后尝试快速登录（登录态失效时会退回扫码）。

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
- 每天 12:30、19:30 检查 B 站热门/排行榜；不登录、不带 cookie、不下载视频。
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

## 已知未验证 / 已知取舍

- **多平台**：Telegram 适配器只在伪造的 fetch 上测过，没连过真实 Bot；微信 / 飞书 / Discord 只有接口
- **身体接口**：只有模拟体，没接过真机；「身体可否决」只在测试里跑过
- **Telegram 边界**：只收文字和 caption，图片 / 语音没接；群里只认 `@机器人用户名` 或回复她
- **QQ 风控**：所有自愈策略都只是「减少登录事件」，不保证不被风控；扫码本身也是登录事件
- **多主人 / 多实例**：不支持，单实例锁会直接拒绝第二个进程
- **文档**：这一版对着代码重新对过（端口数、并发、指令表、仪表盘接口、版本号），但个别细节仍可能飘；发现不一致请提 issue
