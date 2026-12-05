import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export interface Reminder {
  id: string;
  at: string;
  text: string;
  createdAt: string;
  sentAt?: string;
  advanceSentAt?: string;
}

interface Document {
  v: 1;
  reminders: Reminder[];
}

export class ReminderStore {
  constructor(private readonly file = 'data/reminders.json') {}

  private async load(): Promise<Document> {
    try {
      const doc = JSON.parse(await readFile(this.file, 'utf8')) as Partial<Document>;
      return { v: 1, reminders: Array.isArray(doc.reminders) ? doc.reminders : [] };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { v: 1, reminders: [] };
      throw error;
    }
  }

  private async save(doc: Document): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    await writeFile(tmp, JSON.stringify(doc, null, 2), { encoding: 'utf8', mode: 0o600 });
    await chmod(tmp, 0o600).catch(() => undefined);
    await rename(tmp, this.file);
    await chmod(this.file, 0o600).catch(() => undefined);
  }

  async add(text: string, at: Date): Promise<Reminder> {
    const doc = await this.load();
    const reminder: Reminder = {
      id: `r_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      at: at.toISOString(),
      text,
      createdAt: new Date().toISOString(),
    };
    doc.reminders.push(reminder);
    await this.save(doc);
    return reminder;
  }

  async list(): Promise<Reminder[]> {
    return (await this.load()).reminders
      .filter((reminder) => reminder.sentAt === undefined)
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  }

  async remove(id: string): Promise<boolean> {
    const doc = await this.load();
    const before = doc.reminders.length;
    doc.reminders = doc.reminders.filter((reminder) => reminder.id !== id);
    if (doc.reminders.length === before) return false;
    await this.save(doc);
    return true;
  }

  async due(now: Date): Promise<{ final: Reminder[]; advance: Reminder[] }> {
    const doc = await this.load();
    const final: Reminder[] = [];
    const advance: Reminder[] = [];
    for (const reminder of doc.reminders) {
      if (reminder.sentAt !== undefined) continue;
      const at = Date.parse(reminder.at);
      if (Number.isNaN(at)) continue;
      if (at <= now.getTime()) final.push(reminder);
      else if (
        reminder.advanceSentAt === undefined &&
        at - now.getTime() <= 10 * 60_000 &&
        at > now.getTime()
      ) {
        advance.push(reminder);
      }
    }
    return { final, advance };
  }

  async markSent(id: string, field: 'sentAt' | 'advanceSentAt', at = new Date()): Promise<void> {
    const doc = await this.load();
    const reminder = doc.reminders.find((item) => item.id === id);
    if (reminder === undefined) return;
    reminder[field] = at.toISOString();
    await this.save(doc);
  }
}
