# 通道（多平台接入）

> ⚠️ **Telegram 是实验性通道**：只在伪造 fetch 上测过，没连过真实 Bot；主线仍是 QQ。

行为层只认识 `TransportPort`，不知道对面是 QQ、Telegram 还是别的什么。
一条通道 = 一个实现 `TransportPort` 的适配器。

```
NapCat / Telegram / 任意桥  ⇄  TransportPort  ⇄  Agent（策略、记忆、分寸）
```

## 已实现

| 通道 | 状态 | 说明 |
|---|---|---|
| `qq`（OneBot v11 / NapCat） | 默认 | `src/adapters/onebot/` |
| `telegram` | 可选，默认关 | `src/adapters/transport-telegram.ts`，Bot API 长轮询，无 SDK |
| `mock` | 测试用 | `src/adapters/transport-mock.ts` |

多条通道用 `MultiplexTransport` 挂在同一个 Agent 上：入站标来源，出站按 `channel` 路由回原平台。

## 开 Telegram

`config/tidepool.json`：

```json
"channels": {
  "telegram": {
    "enabled": true,
    "token": "<BotFather 给的 token>",
    "allowedChats": ["123456789"]
  }
}
```

- `allowedChats` 非空时只处理这些会话（私聊填用户 id，群填负数 id），留空则全收
- 不填 `enabled` 或 token 为空 → 不创建这条通道，也就不会去连
- 群里的「@她」只认 `@<bot用户名>` 或**回复她的消息**；图片/语音暂不收（需要 `getFile` 二次下载）

## 加一个新平台（三步）

1. 写一个类，实现 `src/ports/transport.ts`：

```ts
export interface TransportPort {
  readonly name: string;
  readonly channel?: Channel;      // 'qq' | 'mock' | 'telegram' | 新加的
  start(): Promise<void>;
  stop(): Promise<void>;
  send(message: OutgoingMessage): Promise<void>;
  onMessage(handler: MessageHandler): () => void;
  setTyping?(chatId: string, chatType: ChatType, typing: boolean): Promise<void>;
  setOnlineStatus?(status: number): Promise<void>;
}
```

2. 在 `src/core/types.ts` 的 `Channel` 里加上名字。

3. 在 `src/adapters/transport-factory.ts` 里按配置决定要不要创建它。

不需要改 `Agent`、`deliver`、策略层——它们只认端口。

## 路由规则

- 入站：`MultiplexTransport` 把消息的 `channel` 改写成来源通道
- 出站：按 `message.channel` 找回对应通道；没匹配到就用第一条
- `setTyping` 只转发给 `qq`（Telegram 的「typing」是另一个 API，暂未接）
- `setOnlineStatus` 转发给第一个支持的通道（目前只有 OneBot）

## 已知取舍

- **不做消息去重跨平台**：同一个人在两个平台说话，是两段独立会话
- **记忆默认共享**：同一个人在群里和私聊的记忆隔离规则不变，跨平台不额外隔离
- **没有统一身份**：Telegram 用户 id 和 QQ 号是两套，不会合并成同一个人
