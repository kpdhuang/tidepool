import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface BiliSearchItem {
  bvid: string;
  title: string;
  author?: string;
  play?: number;
  url: string;
}

interface RawSearch {
  total?: number;
  items?: Array<{ bvid?: string; title?: string; author?: string; play?: number; url?: string }>;
  error?: string;
}

export interface BilibiliBridgeOptions {
  scriptPath?: string;
  nodePath?: string;
  timeoutMs?: number;
  run?: (args: string[]) => Promise<string>;
}

/** BiliBridge 的本地搜索桥：用插件已登录的 jar 做 WBI 搜索。 */
export class BilibiliBridge {
  private readonly scriptPath: string;
  private readonly nodePath: string;

  constructor(private readonly options: BilibiliBridgeOptions = {}) {
    this.scriptPath = options.scriptPath ?? 'scripts/bilibridge-search.mjs';
    this.nodePath = options.nodePath ?? process.execPath;
  }

  async search(keyword: string, limit = 5): Promise<BiliSearchItem[]> {
    const args = ['search', keyword, String(limit)];
    const output =
      this.options.run !== undefined
        ? await this.options.run(args)
        : (
            await execFileAsync(this.nodePath, [this.scriptPath, keyword, String(limit)], {
              timeout: this.options.timeoutMs ?? 30_000,
              maxBuffer: 2_000_000,
            })
          ).stdout;
    const parsed = JSON.parse(output) as RawSearch;
    if (parsed.error !== undefined) return [];
    return (parsed.items ?? [])
      .filter((item): item is { bvid: string; title: string; author?: string; play?: number; url?: string } =>
        typeof item.bvid === 'string' && typeof item.title === 'string',
      )
      .map((item) => ({
        bvid: item.bvid,
        title: item.title,
        author: item.author,
        play: item.play,
        url: item.url ?? `https://www.bilibili.com/video/${item.bvid}`,
      }));
  }
}
