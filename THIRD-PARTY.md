# 第三方组件

本仓库只做**适配和编排**，不打包、不修改下列项目。各自许可以上游为准。

| 组件 | 用途 | 上游 | 许可 | 交付方式 |
|---|---|---|---|---|
| NapCat | QQ 协议端（OneBot v11） | github.com/NapNeko/NapCatQQ | AGPL-3.0 | Docker，自行拉取 |
| OneBot v11 | 协议规范 | onebot.dev | 规范 | — |
| DeepSeek API | 语言模型 | platform.deepseek.com | 商业条款 | API key |
| Florence-2 | 识图 | huggingface.co/microsoft/Florence-2 | MIT | 本地服务 / 自行下载 |
| tesseract | OCR | github.com/tesseract-ocr | Apache-2.0 | apt |
| sherpa-onnx + Aishell3 | TTS | github.com/k2-fsa/sherpa-onnx | Apache-2.0 | pip + 模型 |
| Piper | TTS（备选） | github.com/rhasspy/piper | MIT | 自行安装 |
| faster-whisper | ASR | github.com/SYSTRAN/faster-whisper | MIT | pip |
| ffmpeg | 音频 / 动图 | ffmpeg.org | LGPL/GPL | apt |
| DSH BiliBridge | B 站搜索（可选） | DeepSeek Harness profile | 随 DSH | 可选，不打包 |
| Noto CJK | 大屏字体 | fonts.google.com | OFL | apt |

## 不包含

- 任何角色立绘 / 图片素材（`assets/companion/` 只留说明）
- 任何 API key、token、Cookie
- 任何聊天记录、记忆数据

如果你要使用某个上游组件，请遵守它自己的许可（尤其是 NapCat 的 AGPL：分发修改版时需要开源对应部分）。
