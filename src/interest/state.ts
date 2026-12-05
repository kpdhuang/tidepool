import { chmod, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { ContentItem } from './types.js';

export interface CuriosityState {
  v: 1;
  date: string;
  sentToday: number;
  lastSentAt?: string;
  seen: string[];
  lastItem?: ContentItem;
  lastReactionAt?: string;
}

export async function loadState(file = 'data/curiosity-state.json'): Promise<CuriosityState> {
  try {
    const raw = await readFile(file, 'utf8');
    const doc = JSON.parse(raw) as Partial<CuriosityState>;
    return {
      v: 1,
      date: typeof doc.date === 'string' ? doc.date : '',
      sentToday: typeof doc.sentToday === 'number' ? doc.sentToday : 0,
      lastSentAt: typeof doc.lastSentAt === 'string' ? doc.lastSentAt : undefined,
      seen: Array.isArray(doc.seen) ? doc.seen.slice(-200) : [],
      lastItem: doc.lastItem,
      lastReactionAt: typeof doc.lastReactionAt === 'string' ? doc.lastReactionAt : undefined,
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { v: 1, date: '', sentToday: 0, seen: [] };
    }
    throw error;
  }
}

export async function saveState(state: CuriosityState, file = 'data/curiosity-state.json'): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  await writeFile(tmp, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 });
  await chmod(tmp, 0o600).catch(() => undefined);
  await rename(tmp, file);
  await chmod(file, 0o600).catch(() => undefined);
}
