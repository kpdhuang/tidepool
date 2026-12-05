import type { Channel, ChatType, Message, OutgoingMessage } from '../core/types.js';

export type MessageHandler = (message: Message) => void | Promise<void>;

/**
 * 通道端口。NapCat / SnowLuma / mock 都实现它。
 * core 不知道 OneBot 的存在。
 */
export interface TransportPort {
  readonly name: string;
  /** 这条通道对应的平台；多通道复用同一个 Agent 时用来路由回包 */
  readonly channel?: Channel;
  start(): Promise<void>;
  stop(): Promise<void>;
  send(message: OutgoingMessage): Promise<void>;
  /** 返回取消订阅函数 */
  onMessage(handler: MessageHandler): () => void;
  /**
   * 可选：显示 / 取消「正在输入」。
   * 不是所有协议端都支持，也不一定所有场景都生效——实现方自己决定跳过。
   */
  setTyping?(chatId: string, chatType: ChatType, typing: boolean): Promise<void>;
  /**
   * 可选：设置账号在线状态（11 在线 / 31 离开 / 41 隐身）。
   * 用于「作息即状态」，不是登录行为，不会增加登录事件。
   */
  setOnlineStatus?(status: number): Promise<void>;
}
