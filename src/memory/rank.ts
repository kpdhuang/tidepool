import type { MemoryKind, MemoryRecord } from '../core/types.js';

export interface RankOptions {
  limit: number;
  /** 检索关键词；不传则只按权重与新鲜度排 */
  query?: string;
  minWeight?: number;
  now?: Date;
  /** 类目加成，例如 skill/fact 比 episode 更值得进上下文 */
  kindBonus?: Partial<Record<MemoryKind, number>>;
  /** 最近已经用过的记忆：这轮先不喂，避免每轮都翻同几件旧事 */
  excludeIds?: readonly string[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** 轻量分词：拉丁词 + 中文二元组，够用于关键词重叠，避免引入分词依赖。 */
export function tokenize(input: string): string[] {
  const parts = input
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((part) => part.length > 0);
  const tokens = new Set<string>();
  for (const part of parts) {
    tokens.add(part);
    if (/[\u4e00-\u9fff]/.test(part)) {
      for (let i = 0; i + 2 <= part.length; i += 1) {
        tokens.add(part.slice(i, i + 2));
      }
    }
  }
  return [...tokens];
}

function recencyScore(updatedAt: string, now: Date): number {
  const updated = Date.parse(updatedAt);
  if (Number.isNaN(updated)) return 0;
  const days = Math.max(0, (now.getTime() - updated) / DAY_MS);
  return Math.exp(-days / 30);
}

/**
 * 纯函数：给候选记忆打分并截断。
 * 分数 = 0.35*权重 + 0.30*新鲜度 + 0.35*关键词命中 + 类目加成。
 * 新鲜度和相关性各占 0.30/0.35，避免「几条老的高权重记忆永远霸榜」。
 */
export function rankMemories(records: readonly MemoryRecord[], options: RankOptions): MemoryRecord[] {
  const now = options.now ?? new Date();
  const queryTokens = options.query !== undefined ? tokenize(options.query) : [];
  const excluded = new Set(options.excludeIds ?? []);

  const scored = records
    .filter((record) => record.status === 'active')
    .filter((record) => !excluded.has(record.id))
    .map((record) => {
      const haystack = `${record.text} ${record.tags.join(' ')}`.toLowerCase();
      const overlap = queryTokens.filter((token) => haystack.includes(token)).length;
      const keywordScore = Math.min(1, overlap / 3) * 0.35;
      const bonus = options.kindBonus?.[record.kind] ?? 0;
      const score = record.weight * 0.35 + recencyScore(record.updatedAt, now) * 0.3 + keywordScore + bonus;
      return { record, score };
    })
    .filter((item) => options.minWeight === undefined || item.record.weight >= options.minWeight)
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, Math.max(0, options.limit)).map((item) => item.record);
}
