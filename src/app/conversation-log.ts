import { isOwner, type PolicyConfig } from '../core/policy.js';
import type { ChatType, Message } from '../core/types.js';
import type { ClockPort } from '../ports/clock.js';
import type { RecentLine } from '../ports/context.js';
import { RECENT_LIMIT, RECENT_TTL_MS, type RecentStore } from './recent-store.js';

export interface ConversationLogOptions {
  clock: ClockPort;
  identity: PolicyConfig;
  /** 落盘；不传就只放内存 */
  store?: RecentStore;
  /** 每个会话留多少条，默认 24 */
  limit?: number;
  /** 多久以前的丢掉，默认 45 分钟 */
  ttlMs?: number;
  /** 单条最长多少字，默认 120 */
  lineChars?: number;
  /** 最多保留多少个会话的记录 */
  maxChats?: number;
  /** 去重窗口：记住最近多少个 message id */
  dedupeLimit?: number;
}

/** 单条进上下文的字数上限 */
const LINE_CHARS = 120;
/** 短期上下文最多保留多少个会话 */
const MAX_CHATS = 50;
/** 去重窗口 */
const DEDUPE_LIMIT = 400;

/**
 * 短期对话记录：每个会话「刚说过什么」，群里没被她回应的消息也记。
 * 存内存 + 可选落盘，重启后还能接上；顺便做消息去重。
 */
export class ConversationLog {
  private readonly lines = new Map<string, RecentLine[]>();
  /** 每个会话是群聊还是私聊，私聊时用来挑出「群里刚发生的事」 */
  private readonly kinds = new Map<string, ChatType>();
  private readonly hydrated = new Set<string>();
  private readonly seen = new Set<string>();
  private writes: Promise<void> = Promise.resolve();
  private readonly limit: number;
  private readonly ttl: number;
  private readonly lineChars: number;
  private readonly maxChats: number;
  private readonly dedupeLimit: number;

  constructor(private readonly options: ConversationLogOptions) {
    this.limit = Math.max(4, options.limit ?? RECENT_LIMIT);
    this.ttl = Math.max(60_000, options.ttlMs ?? RECENT_TTL_MS);
    this.lineChars = options.lineChars ?? LINE_CHARS;
    this.maxChats = options.maxChats ?? MAX_CHATS;
    this.dedupeLimit = options.dedupeLimit ?? DEDUPE_LIMIT;
  }

  /** 第一次见到这个会话时，把落盘的记录读回来。 */
  async hydrate(chatId: string, kind?: ChatType): Promise<void> {
    if (kind !== undefined) this.kinds.set(chatId, kind);
    if (this.hydrated.has(chatId)) return;
    this.hydrated.add(chatId);
    const store = this.options.store;
    if (store === undefined) return;
    try {
      const loaded = await store.load(chatId, this.options.clock.now().getTime());
      if (loaded.length === 0) return;
      const merged = [...loaded, ...(this.lines.get(chatId) ?? [])]
        .sort((a, b) => a.at - b.at)
        .slice(-this.limit);
      this.lines.set(chatId, merged);
    } catch (error) {
      console.error('[agent] 短期记录读取失败:', error);
    }
  }

  /** 记下别人说的话；群里即使不回也要记，否则下一句就接不上。 */
  appendIncoming(message: Message): void {
    this.kinds.set(message.chatId, message.chatType);
    if (message.chatType === 'private' && !isOwner(message, this.options.identity)) return;
    const raw = message.text.trim();
    const text =
      raw.length > 0
        ? raw
        : message.images !== undefined && message.images.length > 0
          ? '[图片]'
          : message.voices !== undefined && message.voices.length > 0
            ? '[语音]'
            : '';
    if (text.length === 0) return;
    this.push(message.chatId, {
      id: message.id,
      at: this.options.clock.now().getTime(),
      who: message.senderName ?? message.senderId,
      text: text.slice(0, this.lineChars),
    });
  }

  /** 她自己发出去的话也要进记录，不然会忘了自己刚说过什么。 */
  appendSelf(message: Message, text: string): void {
    const trimmed = text.trim();
    if (trimmed.length === 0) return;
    this.push(message.chatId, {
      at: this.options.clock.now().getTime(),
      text: trimmed.slice(0, this.lineChars),
      self: true,
    });
  }

  /** 每个会话最多留多少条，跨会话拼接时也按这个上限截。 */
  get capacity(): number {
    return this.limit;
  }

  linesOf(chatId: string): readonly RecentLine[] {
    return this.lines.get(chatId) ?? [];
  }

  /** 群里最近说过的话（不含她自己），私聊时拿来「知道群里发生了什么」。 */
  groupLines(): RecentLine[] {
    const out: RecentLine[] = [];
    for (const [chatId, kind] of this.kinds) {
      if (kind !== 'group') continue;
      for (const line of this.lines.get(chatId) ?? []) {
        if (line.self === true) continue;
        out.push(line);
      }
    }
    return out.sort((a, b) => a.at - b.at);
  }

  /** 同一条消息重复投递时返回 true，避免回两遍、花两遍钱。 */
  isDuplicate(message: Message): boolean {
    if (this.seen.has(message.id)) return true;
    this.seen.add(message.id);
    if (this.seen.size > this.dedupeLimit) {
      const oldest = this.seen.values().next().value;
      if (oldest !== undefined) this.seen.delete(oldest);
    }
    return false;
  }

  /** 等落盘写完（停服、测试用）。 */
  async flush(): Promise<void> {
    await this.writes;
  }

  private push(chatId: string, line: RecentLine): void {
    const now = this.options.clock.now().getTime();
    const kept = (this.lines.get(chatId) ?? []).filter((existing) => now - existing.at <= this.ttl);
    kept.push(line);
    this.lines.set(chatId, kept.slice(-this.limit));
    if (this.lines.size > this.maxChats) {
      const oldest = this.lines.keys().next().value;
      if (oldest !== undefined) this.lines.delete(oldest);
    }
    this.persist(chatId);
  }

  private persist(chatId: string): void {
    const store = this.options.store;
    if (store === undefined) return;
    const snapshot = [...(this.lines.get(chatId) ?? [])];
    this.writes = this.writes
      .then(() => store.save(chatId, snapshot))
      .catch((error: unknown) => {
        console.error('[agent] 短期记录落盘失败:', error);
      });
  }
}
