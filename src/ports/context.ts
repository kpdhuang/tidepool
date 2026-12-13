import type { Capability, MemoryRecord, Message } from '../core/types.js';
import type { ModelMessage } from './model.js';

export interface ContextInput {
  message: Message;
  capability: Capability;
  /** 候选记忆（未排序），由构建器决定怎么选 */
  memories: readonly MemoryRecord[];
  /** 最近几轮对话（user/assistant 交替），用于短期上下文 */
  history?: readonly ModelMessage[];
  /** 群里刚发生过的消息（含她没回应的），用于跟上话题 */
  transcript?: readonly RecentLine[];
  /** 本次聊天命中「群黑话」词条 */
  glossary?: readonly { term: string; meaning: string }[];
  /** 当前时间，用于时间感 */
  now?: Date;
  /** 说话人角色（主人/管理员/陌生人），决定用哪套人格 */
  senderRole?: 'owner' | 'admin' | 'stranger';
  /** 联网搜到的资料（拼进提示词，供回答引用） */
  webResults?: string;
  /** 现场风格约束（连续问句/短接话） */
  styleHint?: string;
  /** 身体在场摘要（一行，注入提示词） */
  bodySummary?: string;
  /** 最近用过的记忆 id：本轮先避开，避免每轮都翻同几件旧事 */
  excludeMemoryIds?: readonly string[];
  /** 本轮实际选中的记忆 id（调用方用来做「别重复」记账） */
  onMemoriesSelected?: (ids: readonly string[]) => void;
  /** 主人在当助手用：要完整、结构化的回答，而不是微信式短句 */
  assistantTask?: boolean;
  /** 「找张图」时给模型的说明（找到/没找到） */
  imageNote?: string;
}

/** 群里刚发生过的一句话（含她没回应的那些）。 */
export interface RecentLine {
  /** 消息 id；用来避免和「当前这条」重复 */
  id?: string;
  /** 毫秒时间戳 */
  at: number;
  /** 说话人显示名；她自己说的话不用填 */
  who?: string;
  text: string;
  /** 是不是她自己说的 */
  self?: boolean;
}

/** 上下文端口：Agent 不关心 prompt 怎么拼，只关心拿到 messages。 */
export interface ContextBuilderPort {
  build(input: ContextInput): ModelMessage[];
}
