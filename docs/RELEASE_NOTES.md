# Tidepool v0.3.1（未发布）

> 这一版主要是「把话说准」：补多平台接口、身体接口，把 README 对着实现重写一遍，并明确标出哪些东西还没验证过。

## 新增

- **多平台通道**：`TransportPort` 增加 `channel`，出站按来源通道路由；新增 `MultiplexTransport`
- **Telegram 通道（可选，默认关）**：Bot API 长轮询，零 SDK；配置 `channels.telegram` 才启用
- **README 重写**：对着代码重新对齐（12 个端口、40 个指令、约 30 个接口、并发语义、版本号），并加「不稳定」声明与「已知未验证」

## 变更

- 发布流程统一走 `scripts/package.sh`，CI 产物从此带 `MANIFEST.sha256`
- 夜间说明改成「热点关掉、网络真断」，不再说成「主动登出」

## 注意

- 多平台和身体接口都**没有在真实环境验证过**
- v0.x 期间接口和配置仍会变

# Tidepool v0.3.0

给 AI 一个群友的分寸感——跑在便宜 Linux 小主机上的 QQ 群友。

> v0.3.0 把「拟人」往前推了一截，同时把行为层和身体解耦，为以后接小车留了接口。
> 43 个文件，+1195 / −242，测试 286 → 406。

## 本版新增

### 拟人

- **打断**：同会话严格串行、跨会话并行（上限 3）；私聊保留通道，不受并发上限约束；
  正在投递的回复可被同会话新消息打断（记 `superseded`），已发出的分段不回滚
- **正在输入**：私聊投递期间显示「正在输入…」，只在打字阶段亮（>400ms），发送前取消
- **在线状态跟作息**：睡觉隐身、上班离开、其余在线；10 分钟防抖，风控标记 6 小时内不切换
- **决策文案**：发送治理的 10 个拒绝原因不再在面板里显示英文码

### 身体接口（给 ROS 小车铺路）

- `BodyPort` + 契约 v1：`hello` 上报能力、`ack` 可否决、事件流上报遥测/感知/故障
- `body-mock`：会积分位姿、耗电、撞墙报警的模拟体
- `body-ws`：地瓜派 / ROS 网关走这个
- `npm run robot`：握手、遥测、动作、否决的联调工具

### 面板

- 二维码实时刷新（服务端按需从容器拉取，前端靠 mtime 判断，不闪）
- 点击放大（全屏遮罩，Esc 关闭）
- 屏幕看板：掉登录时整屏铺码，风控时只给提示，右上角可关闭

## 本版修复

- 全局串行调度会让一个群的长间隔把私聊饿死
- 优雅退出卡 90 秒才被 SIGKILL，重启期间在途回复全丢（现在 5 秒上限）
- `net-heal` 在容器还活着只是没登录时也重启，白白产生一次登录事件
- 引用回复只带 id、模型看不懂「这是啥」

## 本版变更

- `app → adapters` 从 17 处降到 9 处（只剩装配根和语音面板），新增 `SpeakerPort` / `AsrPort` / `BilibiliPort`
- `ops` 不再偷偷 `new BingSearch()`，缺实现时明确报错
- 容器不再带 `NAPCAT_QUICK_PASSWORD`，掉登录后手动扫码
- `resume-qq.sh` 不再把 `RestartPolicy` 设成 `always`
- 移除 DSH 远程实例相关部署（`deploy/dsh-remote.service`、`scripts/dsh-switch.sh`）

## 升级注意

1. `policy.botId` 必须等于实际登录的 QQ，否则群里 @ 识别不对
2. `set_input_status` 是 NapCat 扩展，标准 OneBot 实现上会静默跳过
3. 容器没有密码回退，掉登录只能扫码

## 安装

```bash
tar xf tidepool-0.3.0.tar.gz && cd tidepool-0.3.0
scripts/setup.sh      # 主人 QQ、机器人 QQ、群、NapCat token、DeepSeek key
scripts/install.sh    # 依赖 → 构建 → systemd → 自检
```

需要 Docker + NapCat（QQ 登录），步骤见 `docs/INSTALL.md`。

# Tidepool v0.2.1

给 AI 一个群友的分寸感——跑在便宜 Linux 小主机上的 QQ 群友。

> v0.1.0 是早期 alpha；v0.2.0 是第一个稳定版；v0.2.1 修复 kiosk 与 root 脚本问题，推荐使用。

## 本版修复

- 屏幕有 HDMI 信号时 `kiosk.py` 回调参数错误导致白屏
- HDMI 断开时 sway 崩溃循环；现在会等待屏幕接上再启动
- 运行时配置外置到 `/etc/tidepool/`，公开仓库保持白纸
- root 下运行的维护脚本能正确找到仓库路径

## 安装

```bash
tar xf tidepool-0.2.1.tar.gz && cd tidepool-0.2.1
scripts/setup.sh      # 主人 QQ、机器人 QQ、群、NapCat token、DeepSeek key
scripts/install.sh    # 依赖 → 构建 → systemd → 自检
```

需要 Docker + NapCat（QQ 登录），步骤见 `docs/INSTALL.md`。
让 AI 帮你装：先读根目录 `AGENTS.md`。

## 注意

- 仍是 alpha：只有一台机器验证过，接口可能变
- 识图 / 语音 / ASR / B站搜索是可选模块，缺了会降级
- 这个包不含任何数据、密钥、个人 QQ 号或立绘
