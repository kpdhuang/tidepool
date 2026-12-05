import { readFile, writeFile } from 'node:fs/promises';

export type DeferStatus = 'pending' | 'sent' | 'expired' | 'superseded';

export interface DeferItem {
  id: string;
  chatId: string;
  text: string;
  at: string;
  status: DeferStatus;
  sentAt?: string;
}

/** 上班时攒下的问题：落一个 JSONL，重启不丢。 */
export class DeferQueue {
  constructor(private readonly file = 'data/defer.jsonl') {}

  async load(): Promise<DeferItem[]> {
    try {
      const raw = await readFile(this.file, 'utf8');
      return raw
        .split('\n')
        .filter((line) => line.trim().length > 0)
        .map((line) => JSON.parse(line) as DeferItem)
        .filter((item) => typeof item.id === 'string' && typeof item.text === 'string');
    } catch {
      return [];
    }
  }

  private async save(items: readonly DeferItem[]): Promise<void> {
    await writeFile(this.file, items.map((item) => JSON.stringify(item)).join('\n') + (items.length > 0 ? '\n' : ''));
  }

  async enqueue(input: { chatId: string; text: string; at?: string }): Promise<DeferItem> {
    const items = await this.load();
    const item: DeferItem = {
      id: `defer_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      chatId: input.chatId,
      text: input.text.slice(0, 500),
      at: input.at ?? new Date().toISOString(),
      status: 'pending',
    };
    await this.save([...items, item]);
    return item;
  }

  async mark(id: string, status: DeferStatus, now = new Date()): Promise<void> {
    const items = await this.load();
    const next = items.map((item) =>
      item.id === id ? { ...item, status, ...(status === 'sent' ? { sentAt: now.toISOString() } : {}) } : item,
    );
    await this.save(next);
  }

  async pending(_now = new Date()): Promise<DeferItem[]> {
    const items = await this.load();
    return items.filter((item) => item.status === 'pending');
  }

  /** 超过 staleMinutes 还没发出的作废，避免第二天还在回昨天的问题。 */
  async expire(now: Date, staleMinutes: number): Promise<number> {
    const items = await this.load();
    const cutoff = now.getTime() - staleMinutes * 60_000;
    let expired = 0;
    const next = items.map((item) => {
      if (item.status === 'pending' && Date.parse(item.at) < cutoff) {
        expired += 1;
        return { ...item, status: 'expired' as const };
      }
      return item;
    });
    if (expired > 0) await this.save(next);
    return expired;
  }
}
