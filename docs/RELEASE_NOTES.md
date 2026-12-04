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
