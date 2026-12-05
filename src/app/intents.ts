import { readFile, writeFile } from 'node:fs/promises';

export type IntentStatus = 'pending' | 'done' | 'expired';

export interface Intent {
  id: string;
  text: string;
  dueAt: string;
  status: IntentStatus;
  createdAt: string;
}

/** 她自己记下「以后要问/要做的事」：对话后抽 0-1 条，到点由主动性触发。 */
export class IntentStore {
  constructor(private readonly file = 'data/intents.jsonl') {}

  async load(): Promise<Intent[]> {
    try {
      const raw = await readFile(this.file, 'utf8');
      return raw
        .split('\n')
        .filter((line) => line.trim().length > 0)
        .map((line) => JSON.parse(line) as Intent)
        .filter((item) => typeof item.id === 'string' && typeof item.text === 'string');
    } catch {
      return [];
    }
  }

  private async save(items: readonly Intent[]): Promise<void> {
    await writeFile(this.file, items.map((item) => JSON.stringify(item)).join('\n') + (items.length > 0 ? '\n' : ''));
  }

  async add(text: string, dueAt: Date): Promise<Intent> {
    const items = await this.load();
    const intent: Intent = {
      id: `intent_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      text: text.slice(0, 200),
      dueAt: dueAt.toISOString(),
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    await this.save([...items, intent]);
    return intent;
  }

  async pending(now = new Date()): Promise<Intent[]> {
    return (await this.load()).filter((item) => item.status === 'pending' && Date.parse(item.dueAt) <= now.getTime());
  }

  async mark(id: string, status: IntentStatus): Promise<void> {
    const items = await this.load();
    await this.save(items.map((item) => (item.id === id ? { ...item, status } : item)));
  }

  /** 过期未触发的不再留着。 */
  async expire(now: Date): Promise<number> {
    const items = await this.load();
    const cutoff = now.getTime() - 24 * 3_600_000;
    let expired = 0;
    const next = items.map((item) => {
      if (item.status === 'pending' && Date.parse(item.dueAt) < cutoff) {
        expired += 1;
        return { ...item, status: 'expired' as const };
      }
      return item;
    });
    if (expired > 0) await this.save(next);
    return expired;
  }
}
