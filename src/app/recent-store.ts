import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RecentLine } from '../ports/context.js';

/** 每个会话留多少条「刚说过的话」 */
export const RECENT_LIMIT = 24;
/** 更早的话就当过去了，别一直背着 */
export const RECENT_TTL_MS = 45 * 60_000;

export interface RecentStoreOptions {
  dir: string;
  limit?: number;
  ttlMs?: number;
}

function isLine(value: unknown): value is RecentLine {
  if (typeof value !== 'object' || value === null) return false;
  const line = value as Partial<RecentLine>;
  return (
    typeof line.text === 'string' &&
    typeof line.at === 'number' &&
    Number.isFinite(line.at) &&
    (line.who === undefined || typeof line.who === 'string') &&
    (line.self === undefined || typeof line.self === 'boolean')
  );
}

/**
 * 短期对话记录落盘：重启/部署之后她还能接上刚才的话。
 * 每个会话一个文件、几十行，坏了就当没有——绝不因此挡住消息。
 */
export class RecentStore {
  constructor(private readonly options: RecentStoreOptions) {}

  private file(chatId: string): string {
    const safe = chatId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64);
    return join(this.options.dir, `${safe}.json`);
  }

  async load(chatId: string, now: number = Date.now()): Promise<RecentLine[]> {
    try {
      const parsed = JSON.parse(await readFile(this.file(chatId), 'utf8')) as unknown;
      if (!Array.isArray(parsed)) return [];
      const ttl = this.options.ttlMs ?? RECENT_TTL_MS;
      return parsed.filter((line): line is RecentLine => isLine(line) && now - line.at <= ttl);
    } catch {
      return [];
    }
  }

  async save(chatId: string, lines: readonly RecentLine[]): Promise<void> {
    const limit = this.options.limit ?? RECENT_LIMIT;
    const kept = lines.slice(-limit).filter((line) => line.text.trim().length > 0);
    await mkdir(this.options.dir, { recursive: true });
    const file = this.file(chatId);
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(kept), { encoding: 'utf8', mode: 0o600 });
    await rename(tmp, file);
  }
}
