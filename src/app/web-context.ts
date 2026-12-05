import type { SearchHit, WebSearchPort } from '../ports/web-search.js';

const LEAD = /^(?:帮我|给我|替我)?\s*(?:搜一下|搜搜|搜索|搜|查一下|查查|查|上网查|网上查|百度一下)\s*[：:，,]?\s*/u;

/** 从「搜一下 XXX」这类话里取出搜索词；不是搜索请求就返回 null。 */
export function extractSearchQuery(text: string): string | null {
  const trimmed = text.trim();
  const lead = LEAD.exec(trimmed);
  if (lead === null) return null;
  const candidate = trimmed.slice(lead[0].length).replace(/[？?。！!]+$/u, '').trim();
  if (candidate.length < 2 || candidate.length > 120) return null;
  return candidate;
}

export function formatSearchResults(hits: readonly SearchHit[]): string {
  return hits
    .slice(0, 3)
    .map((hit, index) => `${index + 1}. ${hit.title}\n${hit.snippet.slice(0, 160)}\n${hit.url}`)
    .join('\n');
}

/** 搜一次并把结果压成一段可塞进 prompt 的资料；失败/超时就返回 undefined。 */
export async function collectWebContext(
  text: string,
  webSearch: WebSearchPort | undefined,
  timeoutMs = 6_000,
): Promise<string | undefined> {
  if (webSearch === undefined) return undefined;
  const query = extractSearchQuery(text);
  if (query === null) return undefined;
  const hits = await Promise.race([
    webSearch.search(query, 3),
    new Promise<SearchHit[]>((resolve) => setTimeout(() => resolve([]), timeoutMs)),
  ]).catch(() => [] as SearchHit[]);
  if (hits.length === 0) return undefined;
  console.log(`[agent] search q=${query} hits=${hits.length}`);
  return formatSearchResults(hits);
}
