import type { ContentItem, ContentSource } from './types.js';

interface BiliVideo {
  bvid?: string;
  title?: string;
  desc?: string;
  tname?: string;
  owner?: { name?: string };
  stat?: { view?: number };
  pubdate?: number;
  duration?: number;
}

interface BiliResponse {
  code?: number;
  data?: { list?: BiliVideo[] };
}

const UA = 'Mozilla/5.0 (X11; Linux x86_64) Tidepool/0.1';
const REFERER = 'https://www.bilibili.com/';

function cleanText(value: string | undefined, max: number): string {
  if (value === undefined) return '';
  return value
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .trim()
    .slice(0, max);
}

function toItem(video: BiliVideo): ContentItem | undefined {
  const bvid = video.bvid?.trim();
  const title = cleanText(video.title, 120);
  if (bvid === undefined || bvid.length === 0 || title.length === 0) return undefined;
  return {
    id: bvid,
    title,
    url: `https://www.bilibili.com/video/${bvid}`,
    source: 'bilibili',
    author: cleanText(video.owner?.name, 60) || undefined,
    description: cleanText(video.desc, 300) || undefined,
    category: cleanText(video.tname, 30) || undefined,
    tags: video.tname === undefined ? [] : [video.tname],
    views: video.stat?.view,
    durationSeconds: video.duration,
    publishedAt:
      typeof video.pubdate === 'number' ? new Date(video.pubdate * 1000).toISOString() : undefined,
  };
}

/** B 站公开热门/排行榜；不登录、不带 cookie、不下载视频。 */
export class BilibiliSource implements ContentSource {
  readonly name = 'bilibili';

  constructor(
    private readonly options: { fetchImpl?: typeof fetch; perList?: number } = {},
  ) {}

  private async fetchList(url: string): Promise<BiliVideo[]> {
    const fetchImpl = this.options.fetchImpl ?? fetch;
    const response = await fetchImpl(url, {
      headers: { 'user-agent': UA, referer: REFERER, accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return [];
    const body = (await response.json()) as BiliResponse;
    if (body.code !== 0) return [];
    return body.data?.list ?? [];
  }

  async fetch(): Promise<ContentItem[]> {
    const limit = this.options.perList ?? 30;
    const [popular, ranking] = await Promise.all([
      this.fetchList(`https://api.bilibili.com/x/web-interface/popular?ps=${limit}&pn=1`),
      this.fetchList('https://api.bilibili.com/x/web-interface/ranking/v2?rid=0&type=all'),
    ]);
    const byId = new Map<string, ContentItem>();
    for (const video of [...popular, ...ranking]) {
      const item = toItem(video);
      if (item !== undefined && !byId.has(item.id)) byId.set(item.id, item);
    }
    return [...byId.values()];
  }
}
