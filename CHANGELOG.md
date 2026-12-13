# 更新日志

## 未发布

- **契约冻结**：配置键、事件字段、原因码加编译期闸门（`tests/contracts.test.ts`），只允许
  新增、不允许直接改名/删除；改动流程见 `contracts/CONTRACT.md`。
- **评测进 CI**：每次 push 跑 `eval --baseline`，基线回归会直接失败。
- **README 收拢主线**：多平台、身体、ESP32、蓝牙移到 `docs/EXPERIMENTAL.md`，不参与主线验收。

## 未发布

- **需求与模型解耦**：默认 DeepSeek flash（关思考模式），强档 GPT-6.3 astra 只做内部备选。
  用户只控制"需求档位"——面板"需求与花费"里的省钱/标准/认真，或私聊发"省钱模式/标准模式/
  认真模式"；单条消息说"认真点/仔细点"或"简单说"只影响这一条。模型名不出现在输入里，
  具体用哪个由路由器按档位、配额和预算挑。强档每天最多 3 次/¥0.5，超限回落便宜档；
  强档失败自动降级一次；配额与追问状态落 `data/model-router.json`，重启不清零。
- **能对账了**：`node scripts/model-usage.mjs` 直接拉中转站 `/v1/usage`，打印余额、今日请求数、
  list 价与实际扣费（账户按 list 的 6% 结算）以及机器人自己占的份额。实测今天 225 次请求、
  9.28M tokens，list $18.50、实扣 $1.11；余额 48.89 是**余额**不是花费。机器人 43 轮约占
  输入 10.7%、输出 4%，折算约 $0.10，其余都是 DSH 代理会话在用。

- **机器人不再因为一次网络超时整进程崩掉**：线上事故是 scheduler 任务里的
  `fetch ETIMEDOUT` 变成未处理 Promise 拒绝；现在消息入口自己接住失败并记一行摘要，
  另加进程级兜底（只记一行，进程继续），重启期间丢消息的情况不会再出现。
- **QQ 链路可追踪**：每条私聊/群聊生成 `traceId`，串联接收、策略、上下文、模型、发送五个阶段，
  模型侧记录 `promptTokens` / `completionTokens` / `cachedPromptTokens` / `costCny` / 重试次数；
  日志只记结构化字段，不写消息正文、提示词、token 或鉴权头。
- **仪表盘「运行健康」**：新增只读 `GET /api/operational-health` 和面板卡片，分项显示 QQ 桥、
  最近接收、模型最近请求、QQ 最近发送、定时任务、本地/远程终端；缺证据一律显示「未知」，
  **进程活着 ≠ 客户端可用**，手机终端只有网关记到真实 WebSocket 才显示最近连接。
- **运维冒烟脚本**：`node scripts/ops-smoke.mjs --local-only` 检查仪表盘 HTML/摘要、`/term` 跳转、
  本地 ttyd；`--remote-url` 可验证手机入口，真实手机仍需手动点一次并输入命令。
- **视觉模型按需加载**：Florence-2 原来常驻 1.6G，现在空闲 1 小时卸载（`VISION_IDLE_SECONDS`），
  下次带图消息再加载（约 16s，客户端超时 120s）；卸载后 RSS 从 1.5G 回到约 380M。
- **终端与系统运维清理**：停用抢同一端口、一直失败的旧 `ttyd.service`；修掉 PAM 引用已移除的
  `pam_lastlog.so` 导致的每次登录告警；journald 限定 256M / 14 天（原来无上限）。
- **手机也能用仪表盘的 CMD 了**：`/term` 统一整页跳转（WebKitGTK 的 iframe 在这个 kiosk 里
  不绘制，页面能加载但画面空白）：本机跳 `127.0.0.1:7681`，手机/远程跳独立的 Tailscale HTTPS
  入口（`tailscale serve --https=8444`），不再显示「只在本机可用」。
  新增 `deploy/remote-terminal.mjs` 网关：只放行 tailnet 里本机所属账号（`Tailscale-User-Login`），
  页面和 WebSocket 都要过同一道校验，终端仍只以普通用户身份连 127.0.0.1:7681。

- **手机也能用仪表盘的 CMD 了**：`/term` 统一整页跳转（WebKitGTK 的 iframe 在这个 kiosk 里
  不绘制，页面能加载但画面空白）：本机跳 `127.0.0.1:7681`，手机/远程跳独立的 Tailscale HTTPS
  入口（`tailscale serve --https=8444`），不再显示「只在本机可用」。
  新增 `deploy/remote-terminal.mjs` 网关：只放行 tailnet 里本机所属账号（`Tailscale-User-Login`），
  页面和 WebSocket 都要过同一道校验，终端仍只以普通用户身份连 127.0.0.1:7681。
- **仪表盘 DSH 入口不再用 iframe**：直接跳到 DSH 自身的 origin，避免嵌页在手机/WebKit 里
  登录态或渲染异常；入口地址仍由 `/api/dsh/url` 统一给出（本机 loopback / 手机 tailnet）。
- **触屏 kiosk 能退回仪表盘了**：往非仪表盘页面注入「← 仪表盘」按钮，`Esc` 同效；
  15 分钟整页重载只对仪表盘首页生效，不再打断 DSH/终端里正在进行的操作。
- **开发转发不再占用聊天机器人的模型 key**：`tidepool-dev-relay` 只继承最小环境，开发侧模型
  凭据单独走 `TIDEPOOL_DEV_DEEPSEEK_API_KEY` / `TIDEPOOL_DEV_WAWAPI_API_KEY`，不再把
  `DEEPSEEK_API_KEY` 和整包机器人环境透传给 `dsh headless`。

- **主模型 / 备用模型一键切换**：`model.alt` 配置备用模型（现在是 DeepSeek），面板「设置 → 模型」
  点一下即可切换，写入 `data/model-provider.json`；`SwitchableModel` 每条消息重新读开关，**不用重启**。
  两个模型各自按自己的 `pricePerMillion` 记账。
- **模型切到 WawAPI / gpt-6.3-astra（reasoning_effort=low）**：`model.baseUrl=https://wawapii.com/v1`，
  新增 `params.reasoningEffort` 透传（中转站只支持 low/medium/high/xhigh）。实测单轮 prompt 6243
  tokens（其中中转站自带约 4.4k 系统开销），回复正常；价格暂按 DeepSeek 单价记账，待拿到 WawAPI
  实际单价后修正。
- **换模型/中转站更省事**：`model.params` 可覆盖采样参数（temperature / frequency_penalty /
  presence_penalty），兼容要求不同的中转站；`TIDEPOOL_MODEL_KEY` 可临时传 key；
  新增 `node dist/src/cli/model-check.js` 冒烟测试（地址/模型/延迟/token/回复，失败退出码 1）。
- **研究记忆降噪**：「无法从材料中提炼…」这类模型自述、页面介绍不再入库；网上查到的事实只保留最近
  60 条，超出的自动归档，避免新闻把长期记忆挤满。
- **早上不再「没睡醒」40 分钟**：`wakeQuietMinutes` 40→15，重启后最多 15 分钟不接群聊。
- **一周日志巡检优化**：
  - 看门狗按本地日计重启次数（原来按 UTC 日，跨零点多出额度），冷却 30→45 分钟；
    重启 2 次仍连不上就写 `data/qq-bridge-stuck` 并在巡检里标红「需要人工」，不再无脑重启
    （12-11 早上桥哑了 2 小时后自己恢复，期间白重启了 5 次）。
  - `curiosity` 遇到 B 站/模型接口失败（如 HTTP 503）改为跳过退出，不再留 failed 单元。
  - 每日发送上限 300→500（12-11 聊天高峰撞了 6 次）。
  - 「人不在」空档从每天 2 段 20–50 分钟改为 1 段 10–30 分钟（一周 86 次 away 沉默）。
  - 谷底主动接话每小时上限 24→30（一周 94 次 rate-limited）。
- **记忆标上「谁说的」，不再把别人的话当成自己的**：`surfcore` 导入的 574 条主人 QQ 记录、主人原话、
  群友发言、网上资料现在分别标成「主人说过 / 群里有人说过 / 网上看到 / （图片）」，提示词也说明记忆里
  的「我」是说话的人。之前这些第一人称记录（「我是芹江肆」「我一个月瘦了20斤」）被当成她自己的经历。
- **几句不再挤在一条里**：之前「当助手用」的技术问题会整段发，导致一条消息里塞好几句话；现在私聊
  一律按句拆成多条（代码块/链接仍然整段不拆），助手回答保留列表/加粗格式，提示词和长回答预算不变。
- **私聊不再莫名沉默**：决策时间轴里的「沉默」大多是 `burst-cap`——她自己把一条回复拆成几句发，
  10 分钟突发额度（30 条）被自己的分段吃光，下一条就发不出来了。现在主人私聊 bypass 时突发额度
  提到 300/10 分钟、每分钟 30 条，并且同一条回复的后续分段不再重复计入每小时上限；
  助手模式保持不变。
- **私聊保持短句拟人，但不再发一半**：闲聊仍按句拆成几条、间隔 2.5–4.5 秒发；长回复不再截断到
  160 字，而是拆成更多短句完整发完。私聊跳过软限速/会话间隔/「同一句话不重发」，而且已经开始发
  的回复不会因为来了新消息被中途掐断（没开始发时仍会让位）。技术问题当助手答时仍整段一条。
- **巡检误报修复**：
  - `clock`：夜里断网后 timesyncd 常常还没重新同步就判红。NTP 换成国内源（阿里/腾讯/中科大池），
    并且 `NTPSynchronized=no` 时改用 HTTP Date 头核对真实偏差（≤5 秒算正常），不再误报；
  - `onebot`：NapCat 刚重启/刚联网时握手会短暂失败，现在等 4 秒重试一次再判红。
- **群里分得清谁在跟谁说话**：当前群消息在提示词里带上发言人（`芹：…`），群聊提示新增一条：
  别人说的「你/她/他」多半是在说另一个群友，只有 @、叫名字、引用她时才是对她说，别把群友的聊天
  当成在议论自己。
- **发图不再糊**：优先用百度结果里的原图地址（`replaceUrl.ObjURL`），CDN 缩略图只做兜底；
  候选按真实像素面积排序（读图片头拿宽高），过滤 400px 以下的小图，发之前探测直链能否下载。
- **找图发图**：主人私聊里说「找张 XX 的图 / 来张…图 / 结构图？」时，她会先搜一张（百度图搜优先，
  Bing 兜底，并做关键词相关过滤），找到就在文字回复里说「找到了」，文字发完再把图发出去；没找到就
  直说没找到，不再空口承诺。图片直链校验过可下载（image/jpeg），发送串了 `data/send.lock`。
- **私聊当助手用**：主人在私聊里问技术问题/派任务（`帮我…`、`怎么…`、`为什么…`、`是什么`、报错、代码、
  解释、方案…或较长的问题）时自动切「助手应答」：提示词改成先结论后步骤、允许列表/代码块；
  整段一条发出去（不拆碎、不截断、不配表情包、不卖萌），token 预算提到 ≥900，并绕过私聊 40–240 秒
  的聊天间隔，连续追问也能马上答。普通闲聊仍走原来的微信式短句。
- **当场联网查**：不再只认「搜一下 XXX」——疑问句里的陌生词也会查：
  `MCP是什么` / `什么是 MCP` / `你知道 LM Studio 吗` / `「量子纠缠」是什么` / `为什么天是蓝的` / `固态电池怎么样`
  都会先搜一轮再回答；主语是「这个/这个」的泛问不查。主人私聊、以及群里被叫（主人/管理员）时生效。
  搜索结果会写进 prompt（她可以说「我查了一下」），并清掉了搜索超时遗留的定时器。
- **自主查资料**：新增 `tidepool-research.timer`（10:30 / 14:30 / 18:30）。先从最近私聊里让模型挑 1-2 个
  值得查的话题（不够就用兴趣词补），联网搜 → 抓一页正文 → 模型提炼成一条具体事实写进长期记忆
  （tag `web/research`，会过滤页面介绍/广告/内部机制，并对相似事实去重）。白天最多顺手发一条「刚看到…」
  （`TIDEPOOL_RESEARCH_PUSH=0` 可关）。原来的 `web-ingest`（只存搜索标题+摘要、零提炼）已停用。
- **记忆不再翻来覆去讲旧事**：
  - 检索打分改成「权重 0.35 + 新鲜度 0.30 + 关键词 0.35」（原来权重占 0.45），老的几条高权重记忆不再霸榜；
  - 每个会话最近 30 分钟喂过的记忆会被排除，下一轮换一批；
  - 主动搭话挑记忆时跳过 14 天内讲过的，并优先新的；
  - 提示词从「你可能记得：」改成「只是背景，别主动列举、别反复讲同一件旧事」。
- **记忆写入质量**：digest / reflect / compress 的提示词明确不记工具指令和系统内部实现，digest 另加行级过滤；
  清掉了 4 条一直霸榜的内部机制记忆（`!body` 指令、身体 mock、谷价计费、"这是人设"），归档可恢复。
- **被叫出来后能接着聊话题**：话题窗口 60 秒 → 5 分钟（`followUpMs`），跟随概率 45% → 60%；
  窗口内 `work-hours`（上班档）和 `away`（随机「人不在」空档）不再把话题掐断——之前这正是
  「能通过名字唤出来，但一句就被忽略」的主因。窗口内回复也走群聊对话态节奏（3–8 秒）。
- **botId 启动即生效**：Agent 构造时先用配置里的 `policy.botId`，第一条消息带 `selfId` 再自动校正，
  不再依赖「收到第一条消息后才认识自己」。
- **群聊参与度调优**：`config/tidepool.json` 新增 `governor` 段（`groupGapMs`、`chatHourlyCap` 等发送治理参数可配）。
  当前值：群内两条间隔 1–3 分钟（原 3–10 分钟）、每群每小时上限 20 条（原 12）；没被 @ 时接话概率 12%→25%
  （`policy.profiles.offpeak`），每小时接话上限 18→24。解决群里「想接话但被限流挡掉 / 想插话时已经过时」。
- **QQ 桥看门狗**：新增 `tidepool-qq-watchdog.timer`（每 2 分钟）。不再只看 3001 端口，
  而是真的做一次 `get_login_info` 握手；网络在线、连续 3 次失败（约 6 分钟）才 `docker restart napcat`，
  30 分钟冷却、每天最多 3 次。**校园网 23:00–07:00 断网窗口内、或 networkctl 判定离线时直接跳过**，
  不拿夜间断网去重启容器。
- **健康巡检区分「断网」和「桥挂了」**：新增 `network` 检查；夜间断网窗口内视为预期（不红），
  其余时间网络离线会报红。`onebot` 从「端口在听」改成真实握手，并在断网时跳过探测。
- **群聊进入「对话态」**：被 @、主人说话、或她自己两分钟内在群里说过话时，按对话节奏回——
  首条延迟压到 0.8–2.5 秒（原来没被叫要 5 秒–5 分钟），两条之间 3–8 秒（原来 15–45 秒，冷场时 3–10 分钟），
  并放开软限速；这种回复也不再被普通刷屏打断，避免一句话说到一半没了。
- **多段回复不再被每分钟上限拆散**：同一句回复的后续分段不算新消息，不再等 30–60 秒才发下一段。
- **关系库跨进程写修复**：agent 和 proactive 等进程并发写 `relations.json` 时共用 `.tmp` 会 rename ENOENT
  （`tidepool-proactive` 因此失败）；现在临时文件名带 pid，且读-改-写走文件锁。
- **memory-digest 网络失败跳过**：DNS/断网时不再让 timer 单元 failed，下次到点再消化。
- **沉默时段群聊开关**：23:30–07:30 默认不在线，群聊一律不接；仪表盘设置页可一键打开，
  打开后这段时间群里被 @ 必回、没被叫按谷时规则接话，私聊仍然沉默。
  开关存 `data/quiet-chat.json`，切换即生效，不用重启。
- **私聊/群聊记忆模式开关**：新增 `data/memory-mode.json`。`chat`（默认）双向互通——私聊能看到群里
  近期消息和群来源记忆，群里也能看到主人私聊的近期消息和私聊记忆；`safe` 两边完全隔离。
  仪表盘设置页加了一个一键切换按钮，切换后下一条消息就生效，不用重启。
  互通内容带「群·」「私·」前缀标注来源；顺手修正私聊里把群聊近况错标成「主人」的问题。
- **群里被 @ 的回复不再被刷屏顶掉**：之前群里任何一条新消息都会 `superseded` 掉还没发出的回复，
  25 人群里永远回不出来；现在被 @（或叫「鱼鱼」）的回复只被「又一次被 @」打断。
- **burst 限流按会话算**：私聊连聊十几句不再吃掉群里的发送额度（之前是全局 10 分钟窗口）。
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
- **需求路由 v3**：「认真」档不再对寒暄和一句话事实强制上强档（低需求仍走便宜档）；
  「简单说」改为把回复预算封顶到 200 token；设置界面移除主/备模型一键切换，只留应急 API；
  事件加 `requestId` 串联同一条消息；补充终端救援入口文档。
