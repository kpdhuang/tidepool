import { readFile } from 'node:fs/promises';
import type { ImageRef } from '../../core/types.js';

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

/** 优先本地文件（协议端与主机同机），否则下载 URL。 */
export async function loadImage(
  image: ImageRef,
  fetchImpl: FetchLike = fetch,
): Promise<Buffer | undefined> {
  if (image.file !== undefined && image.file.startsWith('/')) {
    try {
      return await readFile(image.file);
    } catch {
      // 落到 URL
    }
  }
  if (image.url !== undefined) {
    try {
      const response = await fetchImpl(image.url, { signal: AbortSignal.timeout(20_000) });
      if (!response.ok) return undefined;
      return Buffer.from(await response.arrayBuffer());
    } catch {
      return undefined;
    }
  }
  return undefined;
}
