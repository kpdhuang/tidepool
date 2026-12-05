import type { MemoryRecord } from '../core/types.js';

export interface ConsolidatedFact {
  kind: 'fact' | 'preference';
  text: string;
}

function normalize(text: string): string {
  return text.replace(/\s+/g, '').toLowerCase();
}

/** 从模型输出里解析 JSON 数组，过滤空/超长/重复。 */
export function parseConsolidated(text: string): ConsolidatedFact[] {
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start < 0 || end <= start) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.slice(start, end + 1));
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out: ConsolidatedFact[] = [];
  const seen = new Set<string>();
  for (const item of parsed) {
    if (typeof item !== 'object' || item === null) continue;
    const kind = (item as { kind?: unknown }).kind;
    const raw = (item as { text?: unknown }).text;
    if (kind !== 'fact' && kind !== 'preference') continue;
    if (typeof raw !== 'string') continue;
    const value = raw.replace(/\s+/g, ' ').trim();
    if (value.length < 2 || value.length > 80) continue;
    const key = normalize(value);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ kind, text: value });
  }
  return out.slice(0, 6);
}

/** 选取尚未合并的 episode，按权重和新鲜度排序。 */
export function selectEpisodes(
  records: readonly MemoryRecord[],
  processed: readonly string[],
  limit = 30,
): MemoryRecord[] {
  const done = new Set(processed);
  return records
    .filter((record) => record.kind === 'episode' && record.status === 'active')
    .filter((record) => !done.has(record.id))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.weight - a.weight)
    .slice(0, limit);
}

/** 去掉与已有记忆或本轮重复的事实。 */
export function dedupeFacts(
  facts: readonly ConsolidatedFact[],
  existing: readonly MemoryRecord[],
): ConsolidatedFact[] {
  const known = new Set(existing.map((record) => normalize(record.text)));
  return facts.filter((fact) => {
    const key = normalize(fact.text);
    if (known.has(key)) return false;
    known.add(key);
    return true;
  });
}

export function buildConsolidationPrompt(episodes: readonly MemoryRecord[]): string {
  return [
    '下面是她和主人的对话记忆片段。请提炼 3-5 条稳定、可复用的事实或偏好。',
    '不要提炼一次性情绪、临时事件、玩笑、推测或人格修改；只提炼主人明确表达、跨对话稳定的偏好/事实；不要编造；每条 4-60 字。',
    'kind 只能是 fact（事实）或 preference（偏好）。',
    '只输出严格 JSON 数组：[{"kind":"fact|preference","text":"..."}]',
    '',
    ...episodes.map((record, index) => `${index + 1}. [${record.id}] ${record.text.slice(0, 300)}`),
  ].join('\n');
}
