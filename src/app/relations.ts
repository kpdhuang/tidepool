/**
 * 关系状态：每个 (群/会话, 人) 的熟悉度，和群的整体熟悉度。
 * 只记「互动次数 + 熟悉度 + 最近时间」，不存聊天内容。
 */
import { readFile, rename, writeFile } from 'node:fs/promises';
import type { Message } from '../core/types.js';
import { withFileLock } from '../core/file-lock.js';

export interface RelationRecord {
  key: string;
  chatId: string;
  senderId?: string;
  /** 0–1 */
  familiarity: number;
  interactions: number;
  lastAt: string;
  /** 沉默后对方追问的次数 / 总次数（用于微调接话意愿） */
  silenceCount?: number;
  silenceFollowUps?: number;
}

export interface RelationSeed {
  chatId: string;
  senderId?: string;
  familiarity: number;
  interactions?: number;
  silenceCount?: number;
  silenceFollowUps?: number;
}

type Role = 'owner' | 'admin' | 'stranger';

function keyOf(chatId: string, senderId?: string): string {
  return senderId === undefined ? `group:${chatId}` : `${chatId}:${senderId}`;
}

function clamp(value: number): number {
  return Math.max(0, Math.min(1, Math.round(value * 1000) / 1000));
}

/** 关系库：JSON 落盘，测试/评测可直接 seed。 */
export class RelationStore {
  /** 串行化写：多个 observe/静默回调并发时不能互相覆盖 */
  private chain: Promise<void> = Promise.resolve();

  constructor(private readonly file = 'data/relations.json') {}

  /**
   * 串行化 + 跨进程文件锁：agent 和 proactive 等定时任务会同时写同一个关系库，
   * 只靠进程内队列会互相覆盖（读-改-写之间插进另一个进程的写）。
   */
  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = (): Promise<T> => withFileLock(this.file, fn);
    const next = this.chain.then(run, run);
    this.chain = next.then(() => undefined, () => undefined);
    return next;
  }

  async load(): Promise<Record<string, RelationRecord>> {
    try {
      const raw = await readFile(this.file, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (typeof parsed !== 'object' || parsed === null) return {};
      return parsed as Record<string, RelationRecord>;
    } catch {
      return {};
    }
  }

  private async save(records: Record<string, RelationRecord>): Promise<void> {
    // 临时文件名必须带 pid：多个进程同时写时共用一个 .tmp 会 rename ENOENT
    const tmp = `${this.file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
    await writeFile(tmp, `${JSON.stringify(records, null, 2)}\n`);
    await rename(tmp, this.file);
  }

  async get(chatId: string, senderId?: string): Promise<RelationRecord | undefined> {
    return (await this.load())[keyOf(chatId, senderId)];
  }

  async senderFamiliarity(chatId: string, senderId: string): Promise<number> {
    return (await this.get(chatId, senderId))?.familiarity ?? 0;
  }

  async groupFamiliarity(chatId: string): Promise<number> {
    return (await this.get(chatId))?.familiarity ?? 0;
  }

  /** 沉默后悔率：沉默后被追问的比例越高，下次越愿意接。 */
  async silenceRegret(chatId: string): Promise<number> {
    const group = await this.get(chatId);
    if (group === undefined || (group.silenceCount ?? 0) === 0) return 0;
    return clamp((group.silenceFollowUps ?? 0) / (group.silenceCount ?? 1));
  }

  /** 结算一次沉默：只记群维度，不记内容。 */
  async noteSilenceOutcome(chatId: string, followedUp: boolean): Promise<void> {
    return this.enqueue(async () => {
    const records = await this.load();
    const key = keyOf(chatId);
    const group = records[key] ?? {
      key,
      chatId,
      familiarity: 0.05,
      interactions: 0,
      lastAt: new Date().toISOString(),
    };
    group.silenceCount = (group.silenceCount ?? 0) + 1;
    if (followedUp) group.silenceFollowUps = (group.silenceFollowUps ?? 0) + 1;
    records[key] = group;
    await this.save(records);
    });
  }

  /** 观察到一条消息：人越常出现越熟，群的整体热度慢慢涨。 */
  async observe(message: Message, role: Role): Promise<void> {
    return this.enqueue(async () => {
    const records = await this.load();
    const now = new Date().toISOString();
    const senderKey = keyOf(message.chatId, message.senderId);
    const sender = records[senderKey] ?? {
      key: senderKey,
      chatId: message.chatId,
      senderId: message.senderId,
      familiarity: role === 'owner' ? 1 : role === 'admin' ? 0.6 : 0.05,
      interactions: 0,
      lastAt: now,
    };
    sender.interactions += 1;
    sender.lastAt = now;
    if (role === 'owner') sender.familiarity = 1;
    else if (role === 'admin') sender.familiarity = clamp(Math.max(sender.familiarity, 0.6) + 0.01);
    else sender.familiarity = clamp(sender.familiarity + 0.02);
    records[senderKey] = sender;

    if (message.chatType === 'group') {
      const groupKey = keyOf(message.chatId);
      const group = records[groupKey] ?? {
        key: groupKey,
        chatId: message.chatId,
        familiarity: 0.05,
        interactions: 0,
        lastAt: now,
      };
      group.interactions += 1;
      group.lastAt = now;
      group.familiarity = clamp(group.familiarity + 0.01);
      records[groupKey] = group;
    }
    await this.save(records);
    });
  }

  /** 显式加入白名单的群按「已熟悉」处理，避免把主人批准的群当陌生群。 */
  async ensureFamiliarity(chatIds: readonly string[], floor: number): Promise<void> {
    return this.enqueue(async () => {
      if (chatIds.length === 0) return;
      const records = await this.load();
      const now = new Date().toISOString();
      for (const chatId of chatIds) {
        const key = keyOf(chatId);
        const group = records[key] ?? {
          key,
          chatId,
          familiarity: floor,
          interactions: 0,
          lastAt: now,
        };
        group.familiarity = Math.max(group.familiarity, clamp(floor));
        records[key] = group;
      }
      await this.save(records);
    });
  }

  /** 评测/测试灌初始状态。 */
  async seed(entries: readonly RelationSeed[]): Promise<void> {
    return this.enqueue(async () => {
    const records: Record<string, RelationRecord> = {};
    const now = new Date().toISOString();
    for (const entry of entries) {
      const key = keyOf(entry.chatId, entry.senderId);
      records[key] = {
        key,
        chatId: entry.chatId,
        ...(entry.senderId !== undefined ? { senderId: entry.senderId } : {}),
        familiarity: clamp(entry.familiarity),
        interactions: entry.interactions ?? 0,
        lastAt: now,
        ...(entry.silenceCount !== undefined ? { silenceCount: entry.silenceCount } : {}),
        ...(entry.silenceFollowUps !== undefined ? { silenceFollowUps: entry.silenceFollowUps } : {}),
      };
    }
    await this.save(records);
    });
  }
}
