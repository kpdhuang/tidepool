import type { ImageMeta } from './metadata.js';

export interface CoarseOptions {
  minBytes: number;
  maxBytes: number;
  minSide: number;
  maxSide: number;
  maxAspect: number;
}

export const DEFAULT_COARSE: CoarseOptions = {
  minBytes: 6_000,
  maxBytes: 8_000_000,
  minSide: 120,
  maxSide: 4096,
  maxAspect: 3,
};

export interface CoarseResult {
  ok: boolean;
  reason: string;
}

/** 粗筛：先挡掉太小、太大、太窄、格式不认识的图。 */
export function coarseFilter(meta: ImageMeta, options: CoarseOptions = DEFAULT_COARSE): CoarseResult {
  if (!meta.mime.startsWith('image/')) return { ok: false, reason: '不是图片' };
  if (meta.bytes < options.minBytes) return { ok: false, reason: '太小' };
  if (meta.bytes > options.maxBytes) return { ok: false, reason: '太大' };
  if (meta.width === undefined || meta.height === undefined) {
    return { ok: false, reason: '读不出尺寸' };
  }
  if (meta.width < options.minSide || meta.height < options.minSide) return { ok: false, reason: '边长太小' };
  if (meta.width > options.maxSide || meta.height > options.maxSide) return { ok: false, reason: '边长太大' };
  const aspect = meta.width / meta.height;
  if (aspect > options.maxAspect || aspect < 1 / options.maxAspect) return { ok: false, reason: '比例太窄' };
  return { ok: true, reason: 'pass' };
}
