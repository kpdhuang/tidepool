# QQ 风控：没有“避免”，只有“降低概率”

这份文档记录我们对 GitHub 上成熟 QQ bot 方案（NapCat、LLOneBot、Lagrange、SnowLuma、go-cqhttp）和社区风控经验的调研结论，以及 Tidepool 自己的应对策略。

## 结论

- **没有任何第三方 QQ 协议端能保证不被风控。** 它们都依赖真实 QQ 客户端或逆向协议，官方随时可以踢下线/封号。
- **唯一“无协议风控”的路线是 QQ 官方机器人 API**，但身份是官方 bot，只能被 @/指令触发，不能像群友一样自由聊天。
- 第三方方案能做的只有：稳定设备/会话、稳定网络、克制登录、克制行为、命中后冷却。

## 成熟方案实际在做什么

| 做法 | 说明 |
|---|---|
| 固定设备/环境 | 持久化 QQ 配置和登录缓存，不频繁重建容器、不换机器 |
| 固定出口 IP | 不频繁切代理/VPN/异地登录 |
| 少扫码/少重启 | 登录本身是风控信号；掉线先等，不连续重试 |
| 行为克制 | 限频、限图/链接、不重复、不批量 @、拟人节奏 |
| 账号质量 | 老号、实名、绑手机；新号/小号风险更高 |
| 命中后冷却 | 暂停发送，不继续拿账号试 |

社区经验（[Reversedeer/QQbot-risk-control](https://github.com/Reversedeer/QQbot-risk-control)）还提到：

- 暂停 bot 业务等风控自然解除（1–2 天到几个月）
- 改密码 + 删除所有已验证设备（保留本机），并在和服务器相同的网络环境下操作
- 不要发色图、xml/json 卡片、重复消息、大量 @、批量文件

## Tidepool 已经做的

- 发送限频、去重、图片/链接上限、每日上限
- 拟人延迟、漏回、作息、静音时段
- 风控标记 → 暂停发送
- 掉线抖动检测（flapping）→ 暂停发送
- 单账号单实例

## 这次踩的坑

- 反复重建 NapCat 容器（设备环境变化）
- 换号/改 `ACCOUNT`（登录环境变化）
- 掉线后短时间内多次扫码/快速登录
- net-heal 把“快速登录尝试”误判成 flapping，导致登录后反而被 pause

## 现在的策略

### 1. 被踢后 6 小时冷却

`net-heal` 检测到 `KickedOffLine` 后：

- 写 `data/qq-kicked-at` 和 `data/qq-cooldown-until`
- 写 `data/qq-state.json`
- 冷却期内**不自动尝试登录**
- dashboard 显示「QQ 冷却中，约剩 X 分钟」，刷新按钮不直接重启

确需强制登录时：

```bash
rm data/qq-cooldown-until data/qq-kicked-at
```

### 2. 状态机

`src/app/qq-state.ts`：

```
logged-in → 已连接
risk      → 账号被风控
cooling   → 刚被踢，6 小时冷却
qr-pending→ 等扫码
offline   → 未连接
```

dashboard `/api/qq/status` 返回 `state`、`cooldownUntil`、`cooldownRemainingMs`。

### 3. 运维规则

- **不要重建 NapCat 容器**，除非升级/排障；重建会改变运行环境
- 保持 `ACCOUNT`、挂载、出口 IP 稳定
- 掉线先等 30–60 分钟再扫码
- 手机 QQ 登录设备管理里删掉旧设备
- 群行为保持低频、拟人

## 如果“稳定”优先

用 QQ 官方机器人 API 承担通知/指令，个人号只负责“像群友”的场景；两条通道并存，掉号时至少还有一条能通知你。
