import { readFile } from 'node:fs/promises';
import type { ImageRef } from '../../core/types.js';
import type { OpsContext, OpsResult } from './context.js';

const USAGE = '把图片和 !换图 一起发给我（png/jpeg/webp/gif，8MB 内）。';

async function load(image: ImageRef): Promise<{ buffer: Buffer; mime: string } | null> {
  if (image.url !== undefined) {
    const response = await fetch(image.url);
    if (!response.ok) return null;
    const mime = (response.headers.get('content-type') ?? 'image/png').split(';')[0] ?? 'image/png';
    return { buffer: Buffer.from(await response.arrayBuffer()), mime };
  }
  if (image.file !== undefined) {
    const mime = image.file.endsWith('.png')
      ? 'image/png'
      : image.file.endsWith('.webp')
        ? 'image/webp'
        : image.file.endsWith('.gif')
          ? 'image/gif'
          : 'image/jpeg';
    return { buffer: await readFile(image.file), mime };
  }
  return null;
}

/** 「!换图 + 图片」→ 存成小屋立绘。 */
export async function setImage(
  ctx: OpsContext,
  images: readonly ImageRef[] | undefined,
): Promise<OpsResult> {
  const image = images?.[0];
  if (image === undefined || ctx.deps.saveAsset === undefined) {
    return { ok: false, text: USAGE };
  }
  let saved = false;
  try {
    const loaded = await load(image);
    if (loaded !== null) saved = await ctx.deps.saveAsset(loaded.buffer, loaded.mime);
  } catch (error) {
    console.error('[agent] 换图失败:', error);
  }
  return {
    ok: saved,
    text: saved ? '换好了，屏幕上的小屋会自动刷新。' : '没换成：只收 png/jpeg/webp/gif，8MB 内。',
  };
}
