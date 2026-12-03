# 配置清单

所有外部输入都在这里。优先级：**环境变量 > `config/tidepool.json` > 默认值**。
配置文件路径默认 `config/tidepool.json`，可用 `TIDEPOOL_CONFIG` 覆盖。
自检：`node dist/src/cli/config-check.js`（`--json` 出机器可读）。

## 1. 身份与权限

| 键 | 默认 | 说明 |
|---|---|---|
| `ownerIds` | —（必填） | 主人 QQ，逗号分隔也支持环境变量 `TIDEPOOL_OWNER_IDS`。主人能聊、能用指令、能触发记忆/语音 |
| `adminIds` | `[]` | 额外管理员（可选）。主人本身始终有管理员权限；额外管理员私聊可聊天、看不到主人私密记忆 |
| `policy.botId` | `''` | 机器人自己的 QQ，用于 @ 检测 |
| `policy.aliases` | `[]` | 群里对她的称呼（如 `她`），命中即视为叫她 |
| `policy.allowedGroups` | 不限制 | 允许发言的群号。**留空 = 所有群都回**，会警告 |

## 2. 连接（NapCat）

| 键 | 默认 | 说明 |
|---|---|---|
| `transport.url` | `ws://127.0.0.1:3001` | OneBot v11 WebSocket |
| `transport.accessToken` | 空 | 必须与 NapCat `onebot11_*.json` 的 token 一致；**所有直连 3001 的客户端都要带** |

环境变量：`TIDEPOOL_QQ_WS`、`TIDEPOOL_QQ_TOKEN`。

## 3. 模型

| 键 | 默认 | 说明 |
|---|---|---|
| `model.baseUrl` | `https://api.deepseek.com` | OpenAI 兼容地址（`TIDEPOOL_MODEL_BASE_URL`） |
| `model.model` | `deepseek-chat` | 模型名（`TIDEPOOL_MODEL`） |
| `model.apiKey` | 空 | 也可用 `DEEPSEEK_API_KEY` |
| `model.pricePerMillion` | 空 | `{input, output, cacheHitInput}`，用于记账 |

## 4. 数据路径

| 键 | 默认 | 说明 |
|---|---|---|
| `storagePath` | `data/memory.json` | 记忆库（`TIDEPOOL_MEMORY_PATH`） |
| `eventsPath` | `data/events.jsonl` | 事件日志（`TIDEPOOL_EVENTS_PATH`） |
| `paths.inbox` | `data/dev-inbox.jsonl` | `!dev` 信箱 |
| `paths.audit` | `data/audit.jsonl` | 审计 |
| `paths.proposals` | `data/proposals.jsonl` | 提案 |
| `paths.interests` | `data/interests.json` | 兴趣档 |
| `paths.reminders` | `data/reminders.json` | 提醒 |
| `paths.reports` | `data/reports` | 报告输出 |
| `paths.glossary` | `data/glossary.json` | 群黑话词典 |

设 `TIDEPOOL_DATA_DIR` 可以把上面 data/ 下的默认值整体挪到别处。

## 4.5 主动性（initiative）

| 键 | 默认 | 说明 |
|---|---|---|
| `initiative.enabled` | `true` | 总开关（`TIDEPOOL_INITIATIVE_ENABLED=0` 可临时关） |
| `initiative.dailyMax` | `4` | 每天最多主动几次 |
| `initiative.minGapMinutes` | `120` | 两次主动的最小间隔 |
| `initiative.silenceHours` | `3` | 主人多久没说话算「想他了」 |
| `initiative.budgetSharePercent` | `30` | 主动搭话最多占每日预算的百分比 |
| `initiative.activeSuppressMinutes` | `90` | 主人刚说过话的这段时间内不插嘴（`TIDEPOOL_INITIATIVE_ACTIVE_MINUTES`） |

详见 [AUTONOMY.md](./AUTONOMY.md)。

## 4.6 时段表（schedule）

| 键 | 默认 | 说明 |
|---|---|---|
| `schedule.online` / `offline` | `07:30` / `23:30` | 在线窗口，之外完全沉默 |
| `schedule.weekend` | `evening` | 周末整天走晚间档 |
| `schedule.periods[]` | 见 example | 每段：`name/from/to/tier/length/defer` |
| `schedule.defer.enabled` | `true` | 上班档攒复杂问题 |
| `schedule.defer.until` | `17:30` | 到点开始回积压 |
| `schedule.defer.maxPerBatch` | `3` | 每档最多回几条 |
| `schedule.defer.staleMinutes` | `720` | 超过 12 小时作废 |
| `schedule.defer.applyToOwner` | `false` | 主人私聊的问题是否也攒到下班（默认否，主人随时能问） |

`model.strong.model` 配强档模型（如 `deepseek-v4-pro`）；不配就和 `model.model` 同一个。

## 5. 上下文与人设

| 键 | 默认 | 说明 |
|---|---|---|
| `personaDir` | 内置通用人格 | 人格目录（`invariants` + 两个模式） |
| `memoryLimit` | `5` | 每轮最多塞几条记忆 |
| `budgetChars` | `3000` | system prompt 字数上限 |
| `context.recentLimit` | `32` | 短期记录每会话多少条 |
| `context.recentTtlMinutes` | `45` | 短期记录保留多久 |
| `proactive.probability` | `0.3` | 定时主动搭话概率 |
| `proactive.minWeight` | `0.5` | 只挑权重够高的记忆来搭话 |

## 6. 策略（她什么时候说话）

| 键 | 默认 | 说明 |
|---|---|---|
| `policy.dailyCostCny` | `1` | 每日预算（`TIDEPOOL_DAILY_BUDGET`）；超了沉默并私聊提醒一次 |
| `policy.groupReplyOnMention` | `true` | 群里被叫必回 |
| `policy.minIntervalMs` | `15000` | 同一会话最小间隔 |
| `policy.followUpMs` | `60000` | 被叫后的跟话窗口 |
| `policy.followUpProbability` | `0.45` | 窗口内别人说话时接话概率 |
| `policy.budgets` | `{local:200,fast:400,strong:1200}` | 各档输出 token 上限 |
| `policy.priceCalendar` | 工作日 9–12/14–18 峰价 | 峰谷表：`from/to/multiplier/weekdaysOnly` |
| `policy.quietHours` | `02:00–07:30` | 静默时段 |
| `policy.profiles` | `peak/offpeak` | 各档接话概率、每小时上限、模型档 |

环境变量：`TIDEPOOL_ALLOWED_GROUPS`、`TIDEPOOL_ALIASES`、`TIDEPOOL_BOT_ID`、`TIDEPOOL_DAILY_BUDGET`。

## 7. 识图

| 键 | 默认 | 说明 |
|---|---|---|
| `vision.provider` | `ocr` | `off/ocr/ollama/openai/blip/florence`（`TIDEPOOL_VISION_PROVIDER`） |
| `vision.baseUrl` | `http://127.0.0.1:11434` | 本地服务地址（`TIDEPOOL_VISION_URL`） |
| `vision.model` | `moondream` | 模型名 |
| `vision.apiKey` | 空 | 云端识图才需要（`VISION_API_KEY`） |

## 8. 语音（TTS / 播放）

| 键 | 默认 | 说明 |
|---|---|---|
| `speaker.enabled` | `true` | 音箱模式（`data/speaker.json` 会覆盖） |
| `speaker.device` | `plughw:1,0` | ALSA 设备（`TIDEPOOL_AUDIO_DEVICE`）；本机是 `plughw:0,7` |
| `speaker.volume` / `pitch` | `70` / `0` | 音量 0–100、音高 −12..12 |
| `speaker.engine` | `sherpa` | `sherpa / piper / kokoro` |
| `speaker.sherpaUrl` | `http://127.0.0.1:11436` | 常驻 TTS（`TIDEPOOL_SHERPA_URL`） |
| `speaker.sherpaPython/ sherpaScript / sherpaSpeaker` | 本机 venv / 脚本 / `100` | 常驻服务不可用时的回退 |
| `speaker.maxChars` | `160` | 单次朗读上限 |
| `speaker.preset` | `moss` | `normal / moss` |
| `speaker.piper` / `model` | 本机 piper 路径 | piper 引擎用 |
| `speaker.kokoroPython` / `kokoroScript` / `kokoroVoice` | 本机路径 / `zf_001` | kokoro 引擎用 |

## 9. 语音输入（ASR）

| 键 | 默认 | 说明 |
|---|---|---|
| `asr.pythonPath` | `~/.dsh/bilibili/asr-venv/bin/python` | faster-whisper venv（`TIDEPOOL_ASR_PYTHON`） |
| `asr.scriptPath` | `scripts/asr-file.py` | 转写脚本（`TIDEPOOL_ASR_SCRIPT`） |
| `asr.silkScriptPath` | `scripts/silk-to-wav.py` | silk 解码 |
| `asr.ffmpegPath` | `ffmpeg` | 转码（`TIDEPOOL_FFMPEG`） |

## 10. B 站 / 网络诊断 / 表情包

| 键 | 默认 | 说明 |
|---|---|---|
| `bilibridge.scriptPath` | `scripts/bilibridge-search.mjs` | BiliBridge 搜索桥（`TIDEPOOL_BRIDGE_SCRIPT`） |
| `bilibridge.nodePath` | 当前 node | 跑桥的 node |
| `net.interface` | `wlp1s0` | `!net` 用的网卡（`TIDEPOOL_NET_IFACE`） |
| `net.probeUrl` | 小米 204 | 外网探针（`TIDEPOOL_NET_PROBE`） |
| `stickers.*` | 见 example | 表情包开关、阈值、粗筛尺寸、库存路径 |

## 11. 系统级输入（不在 JSON 里）

| 位置 | 说明 |
|---|---|
| `.env` | `DEEPSEEK_API_KEY`，600 权限；systemd `EnvironmentFile` |
| `data/panel-token` | 面板注入 token（自动生成，600） |
| `~/qq/napcat/config/onebot11_*.json` | NapCat 的 WS 端口与 token |
| `deploy/*.service` | systemd 单元（含 `Publish`/依赖顺序） |
| `deploy/sway-kiosk.conf` | 屏幕方向、分辨率、触摸 |
| kiosk 单元环境 | `KIOSK_URL`、`KIOSK_IDLE_SECONDS`、`WEBKIT_DISABLE_DMABUF_RENDERER` |
| `scripts/backup.sh` | `DEST` 备份目录（默认 `~/backups/tidepool`） |
| `$HOME/health/*.mjs` | QQ 探针用的 token 从 `config/tidepool.json` 读（可选） |
| `TIDEPOOL_ROOT` | 仓库根路径覆盖（脚本/自主任务用；默认当前目录） |
| `NAPCAT_CONFIG_DIR` | NapCat 配置目录（设置页读 webui.json 用） |
| `DSH_PROFILE_ROOT` | BiliBridge 所在 DSH profile（默认 `~/.dsh/profiles/web`） |
| `SHERPA_MODEL_DIR` / `KOKORO_MODEL` / `ASR_MODEL_DIR` | 本地模型目录（TTS/ASR 用） |

## 12. 校验规则

`config-check` / 启动时会跑：

- **error（拒绝启动）**：没有主人、QQ 号非数字、缺模型 key、URL 协议不对、非本机 NapCat 但没 token
- **warn（只提示）**：没配允许的群（等于不限）、没配 botId/称呼、识图服务不在本机（图片会上传）、音频设备不是本机 ALSA 名、预算 ≤0
