/**
 * 轻量网页正文抓取：给「自主查资料」用。
 * 不引依赖：去掉脚本/样式/标签，合并空白，截断到可塞进模型的长度。
 */

const UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  ldquo: '“',
  rdquo: '”',
  lsquo: '‘',
  rsquo: '’',
};

function decode(input: string): string {
  return input
    .replace(/&#(\d+);/g, (_, digits: string) => String.fromCodePoint(Number(digits)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&([a-z][a-z0-9]+);/gi, (match, name: string) => ENTITIES[name.toLowerCase()] ?? match);
}

/** 把 HTML 压成可读正文。 */
export function htmlToText(html: string): string {
  return decode(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

/** 抓一页正文；非 HTML、超时、错误都返回 undefined，绝不挡任务。 */
export async function fetchReadable(
  url: string,
  options: { timeoutMs?: number; maxChars?: number } = {},
): Promise<string | undefined> {
  if (!/^https?:\/\//iu.test(url)) return undefined;
  try {
    const response = await fetch(url, {
      headers: {
        'user-agent': UA,
        accept: 'text/html,application/xhtml+xml',
        'accept-language': 'zh-CN,zh;q=0.9,en;q=0.6',
      },
      signal: AbortSignal.timeout(options.timeoutMs ?? 8_000),
    });
    if (!response.ok) return undefined;
    const type = response.headers.get('content-type') ?? '';
    if (!type.includes('html')) return undefined;
    const text = htmlToText(await response.text());
    if (text.length < 80) return undefined;
    return text.slice(0, options.maxChars ?? 6_000);
  } catch {
    return undefined;
  }
}
