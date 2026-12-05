# 状态：alpha（v0.3.1-dev）

这是一个**个人自用**的项目，开源是为了给同类想法一个参考实现。

## 已验证

- 一台 8G 内存的旧 Linux 小主机上连续运行数天
- QQ 私聊 / 群聊、识图（Florence + OCR）、TTS（sherpa）、记忆、主动搭话、仪表盘、kiosk
- 414 个测试（策略、记忆、上下文、仪表盘、语音、调度、通道、身体接口、架构约束）

## 未验证

- 真实机器人硬件（`BodyPort` 目前只有模拟体和 WebSocket 适配器）

- 真实 QQ 语音条的端到端转写
- 非本机硬件（声卡、屏幕、蓝牙）
- 多实例 / 多主人
- 跨 NapCat、QQ 版本的兼容性

## 接口稳定性

`v0.x` 期间配置键和事件字段可能变，不承诺兼容。

## 出问题怎么办

1. 先跑 `scripts/doctor.sh`
2. 配置问题跑 `npm run config:check`
3. 需要人看的地方见 `docs/TROUBLESHOOTING.md`（若有）
