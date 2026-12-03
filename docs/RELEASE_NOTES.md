# Tidepool v0.1.0

给 AI 一个群友的分寸感——跑在便宜 Linux 小主机上的 QQ 群友。

## 亮点

- **花钱决定说话**：峰价只在被 @ 时开口，谷价才按概率接话；每日预算是硬上限
- **决策可回放**：`!why` 逐条解释为什么说 / 为什么不说
- **隐私单向门**：私聊记忆不进群；群里发生的事私聊能知道
- **主动性闸门**：静默 / 追问 / 旧事三类候选，受每日次数、间隔、预算约束

## 安装流程

完整步骤见仓库根目录 `INSTALL.md`，一页版：

```bash
tar xf tidepool-0.1.0.tar.gz && cd tidepool-0.1.0
scripts/setup.sh      # 主人 QQ、机器人 QQ、群、NapCat token、DeepSeek key
scripts/install.sh    # 依赖 → 构建 → systemd → 自检
```

需要 Docker + NapCat（QQ 登录），详见 `docs/INSTALL.md`。

## 注意

- 这是早期 alpha：只有一台机器验证过，接口可能变
- 识图 / 语音 / ASR / B站搜索是可选模块，缺了会降级
- 这个包不含任何数据、密钥、个人 QQ 号或立绘
