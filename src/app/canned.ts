import { readFile, rename, writeFile } from 'node:fs/promises';

/** 固定文案池：同类意思轮换着说，避免 24 小时内重复同一句。 */
export const CANNED: Record<string, readonly string[]> = {
  defer: ['下班回你', '下班再说', '这会儿在忙，晚点回你', '等我下班', '上班呢，回头说'],
  catchup: ['刚下班，消息有点多，我一条条看', '下班了，我慢慢翻', '回来了，消息有点多，稍等'],
  budget: ['今天的额度用完了，我先安静着。明天再聊。', '今天花超了，明天再聊', '预算见底了，先歇着'],
};

export interface CannedState {
  /** kind -> 上次用到的下标 */
  index: Record<string, number>;
}

/** 状态文件可能被写坏/写成 {}，这里只保留合法下标，坏字段当作没写过。 */
function sanitizeState(value: unknown): CannedState {
  if (typeof value !== 'object' || value === null) return { index: {} };
  const raw = (value as { index?: unknown }).index;
  if (typeof raw !== 'object' || raw === null) return { index: {} };
  const index: Record<string, number> = {};
  for (const [kind, last] of Object.entries(raw)) {
    if (typeof last === 'number' && Number.isInteger(last) && last >= 0) index[kind] = last;
  }
  return { index };
}

/** 轮换而不是随机：保证连续几次不会撞同一句。 */
export function nextCannedIndex(kind: string, state: CannedState): number {
  const pool = CANNED[kind] ?? [];
  if (pool.length === 0) return 0;
  const last = state.index[kind];
  const base = typeof last === 'number' && Number.isInteger(last) && last >= 0 ? last : -1;
  return (base + 1) % pool.length;
}

/**
 * 取一条固定文案并落盘轮换状态。
 * 文件读写失败就退化成随机，不影响主流程。
 */
export async function pickCanned(
  kind: string,
  options: { statePath?: string; random?: () => number } = {},
): Promise<string> {
  const pool = CANNED[kind] ?? [];
  if (pool.length === 0) return '';
  const path = options.statePath;
  let state: CannedState = { index: {} };
  if (path !== undefined) {
    try {
      state = sanitizeState(JSON.parse(await readFile(path, 'utf8')));
    } catch {
      state = { index: {} };
    }
  }
  const index = path === undefined ? Math.floor((options.random ?? Math.random)() * pool.length) : nextCannedIndex(kind, state);
  if (path !== undefined) {
    state.index[kind] = index;
    const tmp = `${path}.${process.pid}.tmp`;
    try {
      await writeFile(tmp, JSON.stringify(state));
      await rename(tmp, path);
    } catch {
      // 写不了就算了
    }
  }
  return pool[index] ?? pool[0] ?? '';
}
