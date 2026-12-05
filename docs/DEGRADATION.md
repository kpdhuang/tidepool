# 缺模块时的降级

这个项目有很多「可选上游」。缺了不会崩，但功能会少。装之前先看这张表。

| 缺什么 | 表现 | 怎么补 |
|---|---|---|
| NapCat（QQ 协议端） | 主进程起不来（连不上 WS）；仪表盘、config-check、测试照常 | `docs/INSTALL.md` 第 4 步，docker 跑起来并扫码 |
| DeepSeek key | 启动即报 `model.apiKey` 错误 | `scripts/setup.sh` 或 `.env` |
| Florence / 识图服务 | 发图时只回文字，`vision.provider: off` | `vision.provider` 改 `off` 即可正常用；要识图再装 |
| tesseract | 图里的文字读不出（纯 OCR 路径失效） | `apt install tesseract-ocr tesseract-ocr-chi-sim` |
| sherpa TTS | 不出声，只发文字 | `speaker.enabled: false`（默认）或装 sherpa 后开 |
| 音频设备 | 语音播放失败但不影响文字 | `speaker.device` 改成本机 `aplay -l` 里的设备 |
| faster-whisper | 语音条转写不可用，回「听不清」 | 装 venv 并配 `asr.pythonPath` |
| BiliBridge | `!bili` 报「BiliBridge 不可用」 | 配 `DSH_PROFILE_ROOT` 或忽略该功能 |
| 蓝牙 / WiFi 工具 | 设置页对应区块显示不可用 | 非核心功能，忽略 |
| 屏幕 / kiosk | 只影响 HDMI 大屏，不影响 bot | 不装 `tidepool-kiosk` |

## 判断方法

```bash
scripts/doctor.sh          # 服务/端口/QQ 状态
npm run config:check       # 配置完整性
journalctl -u tidepool -n 50 --no-pager
```

原则：**核心（QQ + 模型 + 记忆）能跑，其余都是增强**。
