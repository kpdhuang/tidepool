import { readFile, writeFile } from 'node:fs/promises';

export interface LateReply {
  id: string;
  chatId: string;
  text: string;
  dueAt: string;
  status: 'pending' | 'sent' | 'expired';
}

/** 「漏回补偿」队列：10 分钟后补一句，像人刚看到。 */
export class LateReplies {
  constructor(private readonly file = 'data/late.jsonl') {}

  async load(): Promise<LateReply[]> {
    try {
      const raw = await readFile(this.file, 'utf8');
      return raw
        .split('\n')
        .filter((line) => line.trim().length > 0)
        .map((line) => JSON.parse(line) as LateReply)
        .filter((item) => typeof item.id === 'string' && typeof item.text === 'string');
    } catch {
      return [];
    }
  }

  private async save(items: readonly LateReply[]): Promise<void> {
    await writeFile(this.file, items.map((item) => JSON.stringify(item)).join('\n') + (items.length > 0 ? '\n' : ''));
  }

  async add(chatId: string, text: string, dueAt: Date): Promise<LateReply> {
    const items = await this.load();
    const item: LateReply = {
      id: `late_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      chatId,
      text: text.slice(0, 500),
      dueAt: dueAt.toISOString(),
      status: 'pending',
    };
    await this.save([...items, item]);
    return item;
  }

  async due(now = new Date()): Promise<LateReply[]> {
    return (await this.load()).filter((item) => item.status === 'pending' && Date.parse(item.dueAt) <= now.getTime());
  }

  async mark(id: string, status: LateReply['status']): Promise<void> {
    const items = await this.load();
    await this.save(items.map((item) => (item.id === id ? { ...item, status } : item)));
  }
}
