# ADR-0006：OneBot v11 适配器

- 状态：已采纳
- 日期：2026-12-01

## 背景

QQ 协议端在社区里换过多次（SnowLuma → NapCat），而 SurfCore 的 Windows 绑定正来自这一层。
适配器必须薄、可测、可替换，且不能把 OneBot 的字段泄漏到 core。

## 决策

1. **解析与传输分离**：
   - `adapters/onebot/map.ts` 是纯函数：事件 → `Message`，`OutgoingMessage` → 动作。
   - `adapters/onebot/transport.ts` 只负责连接、重连、收发。
2. **WebSocket 可注入**：`createSocket` 工厂让测试用假 socket，不需要真实 NapCat。
3. **默认用 Node 内置 WebSocket**：不引入 `ws` 依赖，符合「旧机器上少装东西」。
4. **只处理 message 事件**：notice/request 等事件返回 `null`，由后续需求再扩展。
5. **发送失败即抛错**：未连接时 `send` 抛异常，让上层决定重试或丢弃，避免静默丢消息。
6. **鉴权用 query 参数**：`access_token` 拼到 URL，兼容 OneBot v11 的常见做法。

## 后果

- 接 NapCat 只需 `transport-onebot` + `router` 的 `botId`，core 不变。
- 若未来换回 SnowLuma 或别的 OneBot 实现，只要协议兼容，适配器可复用。
- 图片/语音/合并转发暂不解析，`text` 为空的消息仍会进入路由（目前会被 L0 静默）。
