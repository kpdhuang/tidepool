/**
 * 沉默之后发生了什么：对方又问了吗？话题继续了吗？
 * 只观测，不改变策略；给 !why / 以后的调参用。
 */
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { ChatType } from '../core/types.js';
import type { ClockPort } from '../ports/clock.js';
import { overlapScore } from './reply-outcome.js';

export interface SilenceOutcome {
  v: 1;
  at: string;
  chatId: string;
  chatType: ChatType;
  reason: string;
  source: string;
  silenceAt: string;
  waitedMs: number;
  /** 对方有没有再提/再叫 */
  followedUp: boolean;
  mentioned: boolean;
  repeated: boolean;
}

interface PendingSilence {
  chatId: string;
  chatType: ChatType;
  reason: string;
  source: string;
  text: string;
  at: number;
}

export interface SilenceTrackerOptions {
  clock: ClockPort;
  file: string;
  windowMs?: number;
  onError?: (error: unknown) => void;
  /** 每结算一条沉默回调一次；用来把「被追问」写回关系状态 */
  onOutcome?: (record: SilenceOutcome) => void;
}

export class SilenceOutcomeTracker {
  private readonly pending = new Map<string, PendingSilence>();
  private readonly windowMs: number;

  constructor(private readonly options: SilenceTrackerOptions) {
    this.windowMs = options.windowMs ?? 10 * 60_000;
  }

  recordSilence(input: { chatId: string; chatType: ChatType; reason: string; source: string; text: string }): void {
    this.pending.set(input.chatId, { ...input, at: this.options.clock.now().getTime() });
  }

  /** 每条新消息都调用：结算同一会话之前的沉默。 */
  async observe(chatId: string, text: string, mentionCount: number): Promise<void> {
    const pending = this.pending.get(chatId);
    if (pending === undefined) return;
    const now = this.options.clock.now().getTime();
    if (now - pending.at > this.windowMs) {
      this.pending.delete(chatId);
      await this.write(pending, now, false, false, false);
      return;
    }
    this.pending.delete(chatId);
    const mentioned = mentionCount > 0;
    const repeated = overlapScore(text, pending.text) >= 2;
    await this.write(pending, now, mentioned || repeated, mentioned, repeated);
  }

  /** 没有后续消息的沉默，到窗口结束算「没人追问」。 */
  async sweep(): Promise<void> {
    const now = this.options.clock.now().getTime();
    for (const [chatId, pending] of [...this.pending.entries()]) {
      if (now - pending.at <= this.windowMs) continue;
      this.pending.delete(chatId);
      await this.write(pending, now, false, false, false);
    }
  }

  private async write(pending: PendingSilence, now: number, followedUp: boolean, mentioned: boolean, repeated: boolean): Promise<void> {
    const record: SilenceOutcome = {
      v: 1,
      at: new Date(now).toISOString(),
      chatId: pending.chatId,
      chatType: pending.chatType,
      reason: pending.reason,
      source: pending.source,
      silenceAt: new Date(pending.at).toISOString(),
      waitedMs: now - pending.at,
      followedUp,
      mentioned,
      repeated,
    };
    try {
      await mkdir(dirname(this.options.file), { recursive: true });
      await appendFile(this.options.file, `${JSON.stringify(record)}\n`, 'utf8');
      this.options.onOutcome?.(record);
    } catch (error) {
      this.options.onError?.(error);
    }
  }
}

/** 给 !why 用：读今天的沉默后结果，做个小结。 */
export async function readSilenceStats(file: string, today: Date): Promise<{ total: number; followedUp: number; mentioned: number } | undefined> {
  try {
    const raw = await readFile(file, 'utf8');
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(today);
    let total = 0;
    let followedUp = 0;
    let mentioned = 0;
    for (const line of raw.split('\n')) {
      if (line.trim().length === 0) continue;
      const record = JSON.parse(line) as SilenceOutcome;
      const recordDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date(record.at));
      if (recordDay !== day) continue;
      total += 1;
      if (record.followedUp) followedUp += 1;
      if (record.mentioned) mentioned += 1;
    }
    return { total, followedUp, mentioned };
  } catch {
    return undefined;
  }
}
