/**
 * 说完之后有没有人接 —— 把决策闭环回结果。
 *
 * 现在这套系统只记录「为什么说 / 为什么不说」，从不回头看她说完之后发生了什么。
 * 这个模块补的就是那一段：每条发出的消息开一个观察窗口，窗口内本会话来了新消息
 * 就算「被接」，并按延迟和话题重叠给一个置信度。
 *
 * 只观测，不改变策略。自适应（拿接话率去调 casual-miss）是下一步。
 *
 * 两条硬约束：
 *   1. 观测失败绝不能影响主流程 —— 写盘出错只记一笔，不往外抛。
 *   2. 结算要批量写 —— 每来一条消息都做 4 次 syscall 太浪费。
 */
import { appendFile, chmod, mkdir, rename, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { ChatType } from '../core/types.js';
import type { ClockPort } from '../ports/clock.js';

export type OutcomeConfidence = 'high' | 'medium' | 'low' | 'none';

export interface ReplyOutcome {
  v: 1;
  /** 结算时刻 */
  at: string;
  chatId: string;
  chatType: ChatType;
  sentAt: string;
  /** 第一条接话的延迟；没人接就是 null */
  latencyMs: number | null;
  /** 窗口内这个会话来了几条消息 */
  replies: number;
  /** 其中带 @ 的条数（不区分 @ 的是谁，够用来做粗筛） */
  mentionCount: number;
  confidence: OutcomeConfidence;
  /** 发出去那句话的前若干字，便于人工核对 */
  sentPreview: string;
}

export interface OutcomeSink {
  append(record: ReplyOutcome): Promise<void>;
  /** 批量写；没有就退回逐条写 */
  appendMany?(records: readonly ReplyOutcome[]): Promise<void>;
}

/** JSONL 追加；超过上限就轮转成 .1，和 EventStore 一个套路。 */
export class JsonlOutcomeStore implements OutcomeSink {
  private readonly maxBytes: number;
  private prepared = false;

  constructor(
    private readonly file: string,
    options: { maxBytes?: number } = {},
  ) {
    this.maxBytes = options.maxBytes ?? 2_000_000;
  }

  async append(record: ReplyOutcome): Promise<void> {
    await this.appendMany([record]);
  }

  async appendMany(records: readonly ReplyOutcome[]): Promise<void> {
    if (records.length === 0) return;
    if (!this.prepared) {
      await mkdir(dirname(this.file), { recursive: true });
      await chmod(this.file, 0o600).catch(() => undefined);
      this.prepared = true;
    }
    const info = await stat(this.file).catch(() => undefined);
    if (info !== undefined && info.size > this.maxBytes) {
      await rename(this.file, `${this.file}.1`).catch(() => undefined);
    }
    // 一次 syscall 写完整批，而不是每条一次
    const text = `${records.map((record) => JSON.stringify(record)).join('\n')}\n`;
    await appendFile(this.file, text, 'utf8');
    await chmod(this.file, 0o600).catch(() => undefined);
  }
}

export interface ReplyOutcomeOptions {
  clock: ClockPort;
  sink: OutcomeSink;
  /** 观察窗口，默认 5 分钟 */
  windowMs?: number;
  /** 快到可以直接算「接上了」的延迟，默认 60 秒 */
  fastMs?: number;
  /** 预览保留多少字，默认 40 */
  previewChars?: number;
  /** 同时在观察的会话上限，默认 200；超了先结算最老的 */
  maxPending?: number;
  /** 写盘失败时的回调（默认吞掉） */
  onError?: (error: unknown) => void;
}

interface Pending {
  chatId: string;
  chatType: ChatType;
  sentAt: number;
  sentText: string;
  /** 窗口内收到的最后一条，用来算话题重叠 */
  lastIncoming: string;
  replies: number;
  mentionCount: number;
  firstReplyAt: number | null;
}

/** 把一句话切成可比较的 token：中文取二元组，英文取长度 ≥2 的词。 */
export function tokens(text: string): Set<string> {
  const out = new Set<string>();
  for (const word of text.toLowerCase().match(/[a-z0-9]{2,}/g) ?? []) out.add(word);
  const cjk = text.replace(/[^\u4e00-\u9fff]/gu, '');
  for (let i = 0; i + 1 < cjk.length; i += 1) out.add(cjk.slice(i, i + 2));
  return out;
}

/** 两条消息共享的 token 数，用来判断「这条是不是在接她的话」。 */
export function overlapScore(a: string, b: string): number {
  if (a.length === 0 || b.length === 0) return 0;
  const left = tokens(a);
  const right = tokens(b);
  let hits = 0;
  for (const token of left) if (right.has(token)) hits += 1;
  return hits;
}

export function decideConfidence(input: {
  replies: number;
  latencyMs: number | null;
  overlap: number;
  fastMs: number;
}): OutcomeConfidence {
  if (input.replies <= 0 || input.latencyMs === null) return 'none';
  if (input.latencyMs > input.fastMs) return 'low';
  // 共享一个中文二元组就算在接话（"空调" 这种足够说明问题）
  return input.overlap >= 1 ? 'high' : 'medium';
}

/** 观察者：发消息时登记，收消息时记账，到点结算。全部方法都不会抛。 */
export class ReplyOutcomeTracker {
  private readonly pending = new Map<string, Pending>();
  private readonly ready: ReplyOutcome[] = [];
  private readonly windowMs: number;
  private readonly fastMs: number;
  private readonly previewChars: number;
  private readonly maxPending: number;
  private dropped = 0;

  constructor(private readonly options: ReplyOutcomeOptions) {
    this.windowMs = options.windowMs ?? 5 * 60_000;
    this.fastMs = options.fastMs ?? 60_000;
    this.previewChars = options.previewChars ?? 40;
    this.maxPending = options.maxPending ?? 200;
  }

  private now(): number {
    return this.options.clock.now().getTime();
  }

  /** 她刚发出去一条，开窗口。同一会话上一句还没结算的先按当前情况结算掉。 */
  recordSent(chatId: string, chatType: ChatType, text: string): void {
    const existing = this.pending.get(chatId);
    if (existing !== undefined) {
      this.pending.delete(chatId);
      this.ready.push(this.finish(existing));
    }
    this.pending.set(chatId, {
      chatId,
      chatType,
      sentAt: this.now(),
      sentText: text,
      lastIncoming: '',
      replies: 0,
      mentionCount: 0,
      firstReplyAt: null,
    });
    this.trimPending();
  }

  /** 收到一条消息；只统计落在窗口内的（窗口外的交给 sweep 结算成 none）。 */
  observe(chatId: string, text: string, mentionCount = 0): void {
    const entry = this.pending.get(chatId);
    if (entry === undefined) return;
    if (this.now() - entry.sentAt > this.windowMs) return;
    entry.replies += 1;
    entry.mentionCount += mentionCount;
    entry.lastIncoming = text;
    if (entry.firstReplyAt === null) entry.firstReplyAt = this.now();
  }

  /** 把到期的和已完结的都结算掉，交给 sink 落盘。永不抛。 */
  async sweep(): Promise<ReplyOutcome[]> {
    const at = this.now();
    for (const [chatId, entry] of this.pending) {
      if (at - entry.sentAt >= this.windowMs) {
        this.pending.delete(chatId);
        this.ready.push(this.finish(entry));
      }
    }
    if (this.ready.length === 0) return [];
    const drained = this.ready.splice(0, this.ready.length);
    try {
      const sink = this.options.sink;
      if (sink.appendMany !== undefined) await sink.appendMany(drained);
      else for (const record of drained) await sink.append(record);
    } catch (error) {
      // 写盘失败只记一笔，绝不让观测拖垮消息处理
      this.dropped += drained.length;
      this.options.onError?.(error);
    }
    return drained;
  }

  pendingCount(): number {
    return this.pending.size;
  }

  /** 落盘失败丢掉的条数，用于健康检查。 */
  droppedCount(): number {
    return this.dropped;
  }

  /** 防止会话数异常增长时内存无界；超了先把最老的结算掉。 */
  private trimPending(): void {
    while (this.pending.size > this.maxPending) {
      const oldest = this.pending.keys().next();
      if (oldest.done === true) break;
      const entry = this.pending.get(oldest.value);
      this.pending.delete(oldest.value);
      if (entry !== undefined) this.ready.push(this.finish(entry));
    }
  }

  private finish(entry: Pending): ReplyOutcome {
    const latencyMs = entry.firstReplyAt === null ? null : entry.firstReplyAt - entry.sentAt;
    return {
      v: 1,
      at: new Date(this.now()).toISOString(),
      chatId: entry.chatId,
      chatType: entry.chatType,
      sentAt: new Date(entry.sentAt).toISOString(),
      latencyMs,
      replies: entry.replies,
      mentionCount: entry.mentionCount,
      confidence: decideConfidence({
        replies: entry.replies,
        latencyMs,
        overlap: overlapScore(entry.sentText, entry.lastIncoming),
        fastMs: this.fastMs,
      }),
      sentPreview: entry.sentText.slice(0, this.previewChars),
    };
  }
}
