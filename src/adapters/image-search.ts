import type { ImageHit, ImageSearchPort } from '../ports/image-search.js';

/** 抓 Bing 图片搜索：解析 iusc 卡片里的 murl/purl/turl/t。 */
const UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const NAMED: Record<string, string> = { quot: '"', amp: '&', lt: '<', gt: '>', apos: "'", nbsp: ' ' };

function decodeEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, digits: string) => String.fromCodePoint(Number(digits)))
    .replace(/&([a-z]+);/gi, (match, name: string) => NAMED[name.toLowerCase()] ?? match);
}

/** 从 Bing 图片结果页里取直链；优先 https，过滤非图片格式。 */
export function parseBingImages(html: string, limit = 3): ImageHit[] {
  const hits: ImageHit[] = [];
  const seen = new Set<string>();
  for (const chunk of html.split('class="iusc"').slice(1)) {
    const attr = /m="([^"]*)"/.exec(chunk);
    if (attr === null) continue;
    let doc: Record<string, unknown>;
    try {
      doc = JSON.parse(decodeEntities(attr[1] ?? '')) as Record<string, unknown>;
    } catch {
      continue;
    }
    const url = typeof doc['murl'] === 'string' ? doc['murl'] : '';
    if (!/^https?:\/\//iu.test(url)) continue;
    if (!/\.(?:jpe?g|png|webp)(?:\?|$)/iu.test(url)) continue;
    if (seen.has(url)) continue;
    seen.add(url);
    const title = typeof doc['t'] === 'string' ? doc['t'] : '';
    const pageUrl = typeof doc['purl'] === 'string' ? doc['purl'] : '';
    const thumbnail = typeof doc['turl'] === 'string' ? doc['turl'] : '';
    hits.push({
      url,
      ...(title.length > 0 ? { title: title.slice(0, 80) } : {}),
      ...(pageUrl.length > 0 ? { pageUrl } : {}),
      ...(thumbnail.length > 0 ? { thumbnail } : {}),
    });
    if (hits.length >= limit * 3) break;
  }
  hits.sort((a, b) => Number(b.url.startsWith('https')) - Number(a.url.startsWith('https')));
  return hits.slice(0, Math.max(1, limit));
}

export class BingImageSearch implements ImageSearchPort {
  constructor(private readonly options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}) {}

  async search(query: string, limit = 3): Promise<ImageHit[]> {
    const trimmed = query.trim().slice(0, 120);
    if (trimmed.length === 0) return [];
    const fetchImpl = this.options.fetchImpl ?? fetch;
    // images/async 只返回结果本身，和查询相关；普通搜索页在国内网络下常回一堆无关图
    const url = `https://www.bing.com/images/async?q=${encodeURIComponent(trimmed)}&first=1&count=20&mmasync=1&mkt=zh-CN`;
    try {
      const response = await fetchImpl(url, {
        headers: {
          'user-agent': UA,
          accept: 'text/html',
          'accept-language': 'zh-CN,zh;q=0.9',
        },
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 10_000),
      });
      if (!response.ok) return [];
      return parseBingImages(await response.text(), limit);
    } catch {
      return [];
    }
  }
}


function sharesToken(query: string, text: string): boolean {
  const haystack = text.toLowerCase();
  const parts = query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((part) => part.length > 0);
  for (const part of parts) {
    if (haystack.includes(part)) return true;
    if (/[\u4e00-\u9fff]/u.test(part)) {
      for (let i = 0; i + 2 <= part.length; i += 1) {
        if (haystack.includes(part.slice(i, i + 2))) return true;
      }
    }
  }
  return false;
}

interface BaiduItem {
  thumbURL?: string;
  middleURL?: string;
  hoverURL?: string;
  objURL?: string;
  fromPageTitleEnc?: string;
  fromURL?: string;
  width?: number;
  height?: number;
  replaceUrl?: Array<{ ObjURL?: string; ObjUrl?: string }>;
}

/** 百度结果里的原图地址（replaceUrl.ObjURL 是明文原图，CDN 只是缩略图）。 */
export function originalBaiduUrl(item: BaiduItem): string | undefined {
  const raw = item.replaceUrl?.[0]?.ObjURL ?? item.replaceUrl?.[0]?.ObjUrl ?? '';
  if (typeof raw !== 'string' || !/^https?:\/\//iu.test(raw)) return undefined;
  return raw;
}

interface BaiduCandidate {
  original?: string;
  cdn: string;
  title?: string;
  pageUrl?: string;
  width: number;
  height: number;
}

/** 解析成候选（原图优先、按面积排序），实际可用性由 search 里探测。 */
export function parseBaiduCandidates(json: string, query: string): BaiduCandidate[] {
  let doc: { data?: Array<BaiduItem | null> };
  try {
    doc = JSON.parse(json) as { data?: Array<BaiduItem | null> };
  } catch {
    return [];
  }
  const out: BaiduCandidate[] = [];
  const seen = new Set<string>();
  for (const item of doc.data ?? []) {
    if (item === null || typeof item !== 'object') continue;
    const cdn = item.middleURL ?? item.thumbURL ?? item.hoverURL ?? '';
    if (!/^https?:\/\//iu.test(cdn) || seen.has(cdn)) continue;
    const width = Number(item.width) || 0;
    const height = Number(item.height) || 0;
    // 太小的直接丢；超长条幅也不适合发
    if (width > 0 && (width < 400 || height < 200 || width / height > 4)) continue;
    seen.add(cdn);
    const title = (item.fromPageTitleEnc ?? '').replace(/<[^>]+>/g, '').replace(/\s+/gu, ' ').trim();
    if (title.length > 0 && !sharesToken(query, title) && !sharesToken(query, cdn)) continue;
    out.push({
      ...(originalBaiduUrl(item) !== undefined ? { original: originalBaiduUrl(item) } : {}),
      cdn,
      ...(title.length > 0 ? { title: title.slice(0, 80) } : {}),
      ...(item.fromURL !== undefined && /^https?:\/\//iu.test(item.fromURL) ? { pageUrl: item.fromURL } : {}),
      width,
      height,
    });
  }
  return out.sort((a, b) => b.width * b.height - a.width * a.height);
}

/** 纯解析（不做网络探测）：原图地址优先。 */
export function parseBaiduImages(json: string, query: string, limit = 3): ImageHit[] {
  return parseBaiduCandidates(json, query)
    .slice(0, limit)
    .map((candidate) => ({
      url: candidate.original ?? candidate.cdn,
      ...(candidate.title !== undefined ? { title: candidate.title } : {}),
      ...(candidate.pageUrl !== undefined ? { pageUrl: candidate.pageUrl } : {}),
    }));
}

/** 从图片头里读宽高（PNG / JPEG），读不出就返回 0。 */
export function imageDimensions(head: Uint8Array): { width: number; height: number } {
  const view = Buffer.from(head);
  if (view.length >= 24 && view[0] === 0x89 && view[1] === 0x50) {
    return { width: view.readUInt32BE(16), height: view.readUInt32BE(20) };
  }
  if (view.length >= 4 && view[0] === 0xff && view[1] === 0xd8) {
    let i = 2;
    while (i < view.length - 9) {
      if (view[i] !== 0xff) {
        i += 1;
        continue;
      }
      const marker = view[i + 1];
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        return { width: view.readUInt16BE(i + 7), height: view.readUInt16BE(i + 5) };
      }
      const length = view.readUInt16BE(i + 2);
      if (length <= 0) break;
      i += 2 + length;
    }
  }
  return { width: 0, height: 0 };
}

/** 探测图片直链是否真的能下载（类型/大小/宽高），避免发出去是 403/HTML。 */
export async function probeImage(
  url: string,
  options: { timeoutMs?: number; referer?: string; fetchImpl?: typeof fetch } = {},
): Promise<{ ok: boolean; width: number; height: number }> {
  const fetchImpl = options.fetchImpl ?? fetch;
  try {
    const response = await fetchImpl(url, {
      headers: {
        'user-agent': UA,
        accept: 'image/*',
        range: 'bytes=0-8191',
        ...(options.referer !== undefined ? { referer: options.referer } : {}),
      },
      signal: AbortSignal.timeout(options.timeoutMs ?? 6_000),
    });
    if (!response.ok) return { ok: false, width: 0, height: 0 };
    const type = response.headers.get('content-type') ?? '';
    if (!type.startsWith('image/')) return { ok: false, width: 0, height: 0 };
    const head = new Uint8Array(await response.arrayBuffer());
    if (head.byteLength < 8) return { ok: false, width: 0, height: 0 };
    const dims = imageDimensions(head);
    return { ok: true, ...dims };
  } catch {
    return { ok: false, width: 0, height: 0 };
  }
}

export class BaiduImageSearch implements ImageSearchPort {
  constructor(private readonly options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {}) {}

  async search(query: string, limit = 3): Promise<ImageHit[]> {
    const trimmed = query.trim().slice(0, 120);
    if (trimmed.length === 0) return [];
    const fetchImpl = this.options.fetchImpl ?? fetch;
    const url =
      `https://image.baidu.com/search/acjson?tn=resultjson_com&ipn=rj&ct=201326592&lm=-1&ie=utf-8&oe=utf-8` +
      `&word=${encodeURIComponent(trimmed)}&pn=0&rn=20&gsm=1e`;
    let candidates: BaiduCandidate[];
    try {
      const response = await fetchImpl(url, {
        headers: {
          'user-agent': UA,
          accept: 'application/json',
          'accept-language': 'zh-CN,zh;q=0.9',
          referer: 'https://image.baidu.com/',
        },
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 10_000),
      });
      if (!response.ok) return [];
      candidates = parseBaiduCandidates(await response.text(), trimmed).slice(0, 3);
    } catch {
      return [];
    }

    const found: Array<{ hit: ImageHit; area: number }> = [];
    for (const candidate of candidates) {
      if (found.length >= 4) break;
      const base = {
        ...(candidate.title !== undefined ? { title: candidate.title } : {}),
        ...(candidate.pageUrl !== undefined ? { pageUrl: candidate.pageUrl } : {}),
      };
      // 原图优先（CDN 往往只是缩略图，发出去会糊）
      if (candidate.original !== undefined) {
        const probe = await probeImage(candidate.original, { referer: candidate.pageUrl, fetchImpl });
        if (probe.ok) {
          found.push({ hit: { url: candidate.original, ...base }, area: probe.width * probe.height || candidate.width * candidate.height });
          continue;
        }
      }
      const probe = await probeImage(candidate.cdn, { referer: candidate.pageUrl, fetchImpl });
      if (probe.ok) {
        found.push({ hit: { url: candidate.cdn, ...base }, area: probe.width * probe.height || candidate.width * candidate.height });
      }
    }
    // 按真实像素面积从大到小，取最清楚的
    return found
      .sort((a, b) => b.area - a.area)
      .slice(0, limit)
      .map((entry) => entry.hit);
  }
}

/** 图搜入口：百度优先（中文结果准），拿不到再试 Bing。 */
export class WebImageSearch implements ImageSearchPort {
  private readonly baidu: BaiduImageSearch;
  private readonly bing: BingImageSearch;

  constructor(options: { timeoutMs?: number } = {}) {
    this.baidu = new BaiduImageSearch(options);
    this.bing = new BingImageSearch(options);
  }

  async search(query: string, limit = 3): Promise<ImageHit[]> {
    const fromBaidu = await this.baidu.search(query, limit).catch(() => [] as ImageHit[]);
    if (fromBaidu.length > 0) return fromBaidu;
    return this.bing.search(query, limit).catch(() => [] as ImageHit[]);
  }
}
