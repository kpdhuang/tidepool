/**
 * Tidepool 领域对象 —— 通道无关、I/O 无关。
 * 这里的结构一旦改动必须升 v 并提供迁移器（见 docs/adr/0002）。
 */

export type Channel = 'qq' | 'mock' | 'telegram';
export type ChatType = 'private' | 'group';
export type Capability = 'L0' | 'L1' | 'L2' | 'L3';
export type MemoryKind = 'fact' | 'episode' | 'preference' | 'skill' | 'meme' | 'task';
export type MemoryStatus = 'active' | 'archived';

/** 图片引用：协议端能给什么就填什么，识图适配器自己挑可用的。 */
export interface VoiceRef {
  /** HTTP(S) 语音地址 */
  url?: string;
  /** 本地文件路径 */
  file?: string;
  /** 协议端文件 id */
  fileId?: string;
}

export interface ImageRef {
  /** HTTP(S) 图片地址 */
  url?: string;
  /** 本地文件路径（协议端与主机同机时可用） */
  file?: string;
  /** 协议端文件 id */
  fileId?: string;
  /** 协议端给的摘要/alt */
  summary?: string;
  /** OneBot 图片子类型（1 常为表情） */
  subType?: string;
}

/** 通道无关的消息信封。协议端只负责把它填出来。 */
export interface Message {
  v: 1;
  id: string;
  channel: Channel;
  chatType: ChatType;
  /** 群号或私聊会话 id */
  chatId: string;
  senderId: string;
  /** 协议端给的显示名（群名片/昵称）；没有就退回 senderId */
  senderName?: string;
  text: string;
  mentions: string[];
  /** OneBot 事件的 self_id：当前登录的 bot 账号；换号时可自动校正 */
  selfId?: string;
  /** 可选图片；纯图片消息的 text 可以为空 */
  images?: ImageRef[];
  /** 可选语音；纯语音消息的 text 可以为空 */
  voices?: VoiceRef[];
  /** ISO-8601 */
  at: string;
}

/** 待发送的消息。 */
export interface OutgoingMessage {
  /** 从哪条通道来就回哪条；多通道时靠它路由，单通道可不填 */
  channel?: Channel;
  chatType: ChatType;
  chatId: string;
  text: string;
  /** 可选：随文字一起发图（表情包） */
  images?: ImageRef[];
}

/** 表情包评分：好笑 / 反差 / 接话。 */
export interface StickerScores {
  humor: number;
  contrast: number;
  replyability: number;
  total: number;
}

/** 表情包记录：存 URL/本地路径与标签，供以后发送。 */
export interface StickerRecord {
  v: 1;
  id: string;
  hash: string;
  url?: string;
  file?: string;
  mime: string;
  width?: number;
  height?: number;
  bytes: number;
  description?: string;
  tags: string[];
  scores: StickerScores;
  interest: number;
  createdAt: string;
  usedAt?: string;
  uses: number;
  chatId?: string;
  senderId?: string;
}

/** 一条记忆。weight 是衰减后的当前权重，source 是可追溯的出处。 */
export interface MemoryRecord {
  v: 1;
  id: string;
  text: string;
  kind: MemoryKind;
  tags: string[];
  /** 0..1 */
  weight: number;
  source: string;
  status: MemoryStatus;
  createdAt: string;
  updatedAt: string;
}

export interface Usage {
  promptTokens: number;
  completionTokens: number;
  /** 人民币，元 */
  costCny: number;
  /** 命中前缀缓存的输入 token（可选） */
  cachedPromptTokens?: number;
}

/** 一次完整的推理轮次，用于记账与回放。 */
export interface Turn {
  v: 1;
  id: string;
  input: Message;
  capability: Capability;
  output: string;
  usage: Usage;
  startedAt: string;
  endedAt: string;
}
