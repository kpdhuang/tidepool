/** 联网搜索：抓 Bing 的结果页，取标题/链接/摘要；不依赖付费 API。 */

const UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const CACHE_MS = 10 * 60_000;
const MAX_QUERY = 200;

export interface SearchHit {
  title: string;
  url: string;
  snippet: string;
}

export interface WebSearchLike {
  search(query: string): Promise<SearchHit[]>;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ensp: ' ',
  emsp: ' ',
  thinsp: ' ',
  middot: '·',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  laquo: '«',
  raquo: '»',
  deg: '°',
  times: '×',
  divide: '÷',
  plusmn: '±',
  copy: '©',
  reg: '®',
  trade: '™',
  yen: '¥',
  euro: '€',
  pound: '£',
};

function decodeEntities(input: string): string {
  return input
    .replace(/&#(\d+);/g, (_, digits: string) => String.fromCodePoint(Number(digits)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&([a-z][a-z0-9]+);/gi, (match, name: string) => NAMED_ENTITIES[name.toLowerCase()] ?? match);
}

function stripTags(html: string): string {
  return decodeEntities(
    html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, ''),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

/** Bing 有些结果包成 /ck/a?...&u=a1<base64url>，这里还原成真实地址。 */
function unwrapBingUrl(raw: string): string {
  try {
    const url = new URL(raw);
    if (url.hostname.endsWith('bing.com') && url.pathname === '/ck/a') {
      const wrapped = url.searchParams.get('u');
      if (wrapped !== null && wrapped.startsWith('a1')) {
        const decoded = Buffer.from(
          wrapped.slice(2).replace(/-/g, '+').replace(/_/g, '/'),
          'base64',
        ).toString('utf8');
        if (/^https?:\/\//i.test(decoded)) return decoded;
      }
    }
    return raw;
  } catch {
    return raw;
  }
}

/** 解析 Bing 结果页：每个 b_algo 块取一条。 */
export function parseBingHtml(html: string): SearchHit[] {
  const chunks = html
    .split(/<li[^>]*class="[^"]*\bb_algo\b[^"]*"[^>]*>/i)
    .slice(1);

  const hits: SearchHit[] = [];
  for (const chunk of chunks) {
    const body = chunk.split('</li>')[0] ?? '';
    const heading = /<h2[^>]*>([\s\S]*?)<\/h2>/i.exec(body);
    if (heading === null) continue;
    const title = stripTags(heading[1] ?? '');
    const href = /<a[^>]+href="([^"]+)"/i.exec(heading[1] ?? '')?.[1];
    if (title.length === 0 || href === undefined) continue;

    const url = unwrapBingUrl(decodeEntities(href));
    if (!/^https?:\/\//i.test(url)) continue;

    const paragraph = /<p[^>]*>([\s\S]*?)<\/p>/i.exec(body);
    const snippet =
      paragraph === null
        ? ''
        : stripTags(paragraph[1] ?? '').replace(/\s*阅读更多$/, '').replace(/\s*Read more$/i, '');

    hits.push({ title, url, snippet });
  }
  return hits;
}

export class BingSearch implements WebSearchLike {
  private readonly fetchImpl: typeof fetch;
  private readonly cache = new Map<string, { at: number; hits: SearchHit[] }>();

  constructor(private readonly options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async search(query: string, limit = 5): Promise<SearchHit[]> {
    const trimmed = query.trim().slice(0, MAX_QUERY);
    if (trimmed.length === 0) return [];

    const cached = this.cache.get(trimmed);
    if (cached !== undefined && Date.now() - cached.at < CACHE_MS) {
      return cached.hits.slice(0, limit);
    }

    const url = `https://cn.bing.com/search?q=${encodeURIComponent(trimmed)}&setlang=zh-CN&count=10`;
    try {
      const response = await this.fetchImpl(url, {
        headers: {
          'user-agent': UA,
          accept: 'text/html',
          'accept-language': 'zh-CN,zh;q=0.9,en;q=0.6',
        },
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 12_000),
      });
      if (!response.ok) return [];
      const hits = parseBingHtml(await response.text()).slice(0, Math.max(1, limit));
      if (hits.length > 0) this.cache.set(trimmed, { at: Date.now(), hits });
      return hits;
    } catch {
      return [];
    }
  }
}
