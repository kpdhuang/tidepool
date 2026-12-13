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

const QUESTION_TAIL = /^(.{2,40}?)\s*(?:是什么|是啥|啥意思|什么意思|是谁|怎么用|有什么用|怎么样|是干什么的|干啥的|多少钱|哪年|什么时候|为什么)\s*[？?！!。]*$/u;
const QUESTION_HEAD = /^(?:什么是|啥是|谁是|了解一下|了解下|问一下)\s*(.{2,40})$/u;
const QUOTED = /[「『“"]([^」』”"]{2,20})[」』”"]/u;
const LATIN = /\b([A-Za-z][A-Za-z0-9.+#_-]*(?:\s+[A-Za-z][A-Za-z0-9.+#_-]*){0,3})\b/u;
const ASKS = /[？?]|吗|呢|什么|啥|怎么|为什么|啥意思/u;
const STOP_WORDS = new Set(['ok', 'okay', 'hi', 'hello', 'lol', 'www', 'http', 'https', 'com', 'cn']);

function cleanTopic(raw: string): string {
  return raw
    .replace(/^[\s，,。.!！?？、:：]+/u, '')
    .replace(/^(?:你知道|知道|请问|那个|这个|一下|帮我|给我)\s*/u, '')
    .replace(/^[「『“"]|[」』”"]$/gu, '')
    .replace(/[\s，,。.!！?？、:：~～]+$/u, '')
    .trim();
}

function searchable(topic: string): boolean {
  if (topic.length < 2 || topic.length > 40) return false;
  if (STOP_WORDS.has(topic.toLowerCase())) return false;
  if (/^[\d.\s]+$/u.test(topic)) return false;
  return true;
}

/**
 * 推断「这句话里有什么值得当场查一下」：
 * 先看显式搜索指令，再看疑问句（X是什么 / 什么是X / 引号里的词 / 英文专名）。
 * 判断不出来就返回 null，别为了查而查。
 */
export function inferSearchQuery(text: string): string | null {
  const explicit = extractSearchQuery(text);
  if (explicit !== null) return explicit;

  const trimmed = text.trim();
  if (trimmed.length === 0 || trimmed.length > 120) return null;

  const tail = QUESTION_TAIL.exec(trimmed);
  if (tail !== null) {
    const topic = cleanTopic(tail[1] ?? '');
    if (searchable(topic)) return topic;
  }
  const head = QUESTION_HEAD.exec(trimmed);
  if (head !== null) {
    const topic = cleanTopic(head[1] ?? '');
    if (searchable(topic)) return topic;
  }
  // 「为什么天是蓝的」「如何学 Rust」这类整句就是一个问题，直接查原句
  if (/^(?:为什么|如何)/u.test(trimmed) && trimmed.length >= 5 && trimmed.length <= 40) {
    return trimmed;
  }
  if (ASKS.test(trimmed)) {
    const quoted = QUOTED.exec(trimmed);
    if (quoted !== null) {
      const topic = cleanTopic(quoted[1] ?? '');
      if (searchable(topic)) return topic;
    }
    // 「你知道 LM Studio 吗」这类：只取短句里的英文专名，避免把整句英文查了
    if (trimmed.length <= 80) {
      const latin = LATIN.exec(trimmed);
      if (latin !== null) {
        const topic = cleanTopic(latin[1] ?? '');
        if (searchable(topic)) return topic;
      }
    }
  }
  return null;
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
  const query = inferSearchQuery(text);
  if (query === null) return undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<SearchHit[]>((resolve) => {
    timer = setTimeout(() => resolve([]), timeoutMs);
  });
  const hits = await Promise.race([webSearch.search(query, 3), timedOut])
    .catch(() => [] as SearchHit[])
    .finally(() => {
      if (timer !== undefined) clearTimeout(timer);
    });
  if (hits.length === 0) return undefined;
  console.log(`[agent] search q=${query} hits=${hits.length}`);
  return formatSearchResults(hits);
}
