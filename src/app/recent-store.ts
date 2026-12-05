import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { RecentLine } from '../ports/context.js';
import { withFileLock } from '../core/file-lock.js';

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

/** 同一行的身份：入站消息用 id，她自己说的话用时间+内容。 */
function lineKey(line: RecentLine): string {
  if (line.id !== undefined) return `id:${line.id}`;
  return `say:${line.at}:${line.self === true ? 1 : 0}:${line.who ?? ''}:${line.text}`;
}

/**
 * 合并两批「刚说过的话」：按 {@link lineKey} 去重、按时间排序、只留最近 limit 条。
 * 去重是必须的——同一句话会同时存在于内存和落盘文件里。
 */
export function mergeRecentLines(
  groups: readonly (readonly RecentLine[])[],
  limit: number = RECENT_LIMIT,
): RecentLine[] {
  const seen = new Set<string>();
  const merged: RecentLine[] = [];
  for (const group of groups) {
    for (const line of group) {
      if (line.text.trim().length === 0) continue;
      const key = lineKey(line);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(line);
    }
  }
  merged.sort((a, b) => a.at - b.at);
  return merged.slice(-Math.max(1, limit));
}

/**
 * 短期对话记录落盘：重启/部署之后她还能接上刚才的话。
 * 每个会话一个文件、几十行，坏了就当没有——绝不因此挡住消息。
 *
 * 注意：tape 会被多个进程写（agent 进程、proactive/其他 CLI），所以
 * {@link RecentStore.merge} 用文件锁做读-改-写，不能整份覆盖。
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

  /** 整份覆盖（只有测试和「确实要重置」时才用）。 */
  async save(chatId: string, lines: readonly RecentLine[]): Promise<void> {
    const limit = this.options.limit ?? RECENT_LIMIT;
    const kept = mergeRecentLines([lines], limit);
    await this.write(chatId, kept);
  }

  /**
   * 把一批话并进落盘记录：读-改-写全程持锁，不会盖掉别的进程刚写进去的行。
   * agent 和 proactive 同时写同一个会话时，两边的话都留得住。
   */
  async merge(chatId: string, lines: readonly RecentLine[], now: number = Date.now()): Promise<void> {
    const limit = this.options.limit ?? RECENT_LIMIT;
    await withFileLock(this.file(chatId), async () => {
      const existing = await this.load(chatId, now);
      await this.write(chatId, mergeRecentLines([existing, lines], limit));
    });
  }

  private async write(chatId: string, lines: readonly RecentLine[]): Promise<void> {
    await mkdir(this.options.dir, { recursive: true });
    const file = this.file(chatId);
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(lines), { encoding: 'utf8', mode: 0o600 });
    await rename(tmp, file);
  }
}
