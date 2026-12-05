import type { Message, OutgoingMessage } from '../core/types.js';

export type MessageHandler = (message: Message) => void | Promise<void>;

/**
 * 通道端口。NapCat / SnowLuma / mock 都实现它。
 * core 不知道 OneBot 的存在。
 */
export interface TransportPort {
  readonly name: string;
  start(): Promise<void>;
  stop(): Promise<void>;
  send(message: OutgoingMessage): Promise<void>;
  /** 返回取消订阅函数 */
  onMessage(handler: MessageHandler): () => void;
}
