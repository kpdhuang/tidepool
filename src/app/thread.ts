import { readFileSync, writeFileSync } from 'node:fs';
import type { RecentLine } from '../ports/context.js';

/** 一次话题线程：群 @ 锚定，私聊按 idle 切分。 */
export interface ThreadState {
  chatId: string;
  anchorAt: number;
  /** 最后一次活动时间，用来做滑动窗口 */
  lastSeenAt: number;
  snapshot: readonly RecentLine[];
  turns: number;
}

export class Threads {
  private readonly map = new Map<string, ThreadState>();
  private loaded = false;
  private lastSave = 0;

  constructor(private readonly file?: string) {}

  private ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    if (this.file === undefined) return;
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as Record<string, ThreadState>;
      for (const [chatId, state] of Object.entries(raw)) this.map.set(chatId, state);
    } catch {
      // 没有或损坏就当空
    }
  }

  private save(force = false): void {
    if (this.file === undefined) return;
    const now = Date.now();
    if (!force && now - this.lastSave < 2_000) return;
    this.lastSave = now;
    try {
      writeFileSync(this.file, JSON.stringify(Object.fromEntries(this.map)));
    } catch {
      // 持久化失败不影响对话
    }
  }

  open(chatId: string, anchorAt: number, snapshot: readonly RecentLine[]): ThreadState {
    this.ensureLoaded();
    const state: ThreadState = { chatId, anchorAt, lastSeenAt: anchorAt, snapshot: snapshot.slice(-30), turns: 0 };
    this.map.set(chatId, state);
    this.save(true);
    return state;
  }

  active(chatId: string, now: number, windowMs: number): ThreadState | undefined {
    this.ensureLoaded();
    const state = this.map.get(chatId);
    if (state === undefined) return undefined;
    if (now - state.lastSeenAt > windowMs) {
      this.map.delete(chatId);
      return undefined;
    }
    state.lastSeenAt = now;
    this.save();
    return state;
  }

  close(chatId: string): void {
    this.ensureLoaded();
    this.map.delete(chatId);
    this.save(true);
  }
}

/** 私聊按空闲切线程：只保留最后一段连续对话（间隔超过 gap 就切新线程）。 */
export function cutTailByGap(lines: readonly RecentLine[], gapMs: number): RecentLine[] {
  if (lines.length === 0) return [];
  let start = lines.length - 1;
  for (let i = lines.length - 1; i > 0; i -= 1) {
    const current = lines[i];
    const previous = lines[i - 1];
    if (current === undefined || previous === undefined) break;
    if (current.at - previous.at > gapMs) {
      start = i;
      break;
    }
  }
  return lines.slice(start);
}
