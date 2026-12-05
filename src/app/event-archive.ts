import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export interface ArchiveOptions {
  /** 保留最近多少天 */
  keepDays?: number;
  /** 归档目录，默认事件文件旁边的 events-archive/ */
  archiveDir?: string;
  now?: Date;
}

export interface ArchiveResult {
  kept: number;
  archived: number;
  dropped: number;
}

function monthKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 7);
}

/**
 * 把超过保留期的事件挪进按月归档，events.jsonl 只留最近 N 天。
 * 周报/预算只关心最近，历史留在 events-archive/YYYY-MM.jsonl 里可查。
 */
export async function archiveEvents(file: string, options: ArchiveOptions = {}): Promise<ArchiveResult> {
  const keepDays = options.keepDays ?? 30;
  const now = options.now ?? new Date();
  const archiveDir = options.archiveDir ?? join(dirname(file), 'events-archive');

  let raw: string;
  try {
    raw = await readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { kept: 0, archived: 0, dropped: 0 };
    }
    throw error;
  }

  const cutoff = now.getTime() - keepDays * 86_400_000;
  const keep: string[] = [];
  const buckets = new Map<string, string[]>();
  let dropped = 0;

  for (const line of raw.split('\n')) {
    if (line.trim().length === 0) continue;
    let at: number | undefined;
    try {
      const parsed = JSON.parse(line) as { at?: unknown };
      if (typeof parsed.at === 'string') at = Date.parse(parsed.at);
    } catch {
      dropped += 1;
      continue;
    }
    if (at === undefined || Number.isNaN(at)) {
      dropped += 1;
      continue;
    }
    if (at >= cutoff) {
      keep.push(line);
      continue;
    }
    const key = monthKey(at);
    const bucket = buckets.get(key) ?? [];
    bucket.push(line);
    buckets.set(key, bucket);
  }

  if (buckets.size === 0 && dropped === 0) {
    return { kept: keep.length, archived: 0, dropped };
  }

  await mkdir(archiveDir, { recursive: true });
  let archived = 0;
  for (const [month, lines] of buckets) {
    const target = join(archiveDir, `events-${month}.jsonl`);
    const existing = await readFile(target, 'utf8').catch(() => '');
    const prefix = existing.length > 0 && !existing.endsWith('\n') ? `${existing}\n` : existing;
    await writeFile(target, `${prefix}${lines.join('\n')}\n`, { encoding: 'utf8', mode: 0o600 });
    archived += lines.length;
  }

  const tmp = `${file}.tmp`;
  await writeFile(tmp, keep.length > 0 ? `${keep.join('\n')}\n` : '', { encoding: 'utf8', mode: 0o600 });
  await rename(tmp, file);
  await stat(file).catch(() => undefined);

  return { kept: keep.length, archived, dropped };
}
