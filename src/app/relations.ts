/**
 * 关系状态：每个 (群/会话, 人) 的熟悉度，和群的整体熟悉度。
 * 只记「互动次数 + 熟悉度 + 最近时间」，不存聊天内容。
 */
import { readFile, writeFile } from 'node:fs/promises';
import type { Message } from '../core/types.js';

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
  constructor(private readonly file = 'data/relations.json') {}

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
    await writeFile(this.file, `${JSON.stringify(records, null, 2)}\n`);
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
  }

  /** 观察到一条消息：人越常出现越熟，群的整体热度慢慢涨。 */
  async observe(message: Message, role: Role): Promise<void> {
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
  }

  /** 评测/测试灌初始状态。 */
  async seed(entries: readonly RelationSeed[]): Promise<void> {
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
  }
}
