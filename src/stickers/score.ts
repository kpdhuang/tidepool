import type { ImageMeta } from './metadata.js';

export interface InterestSignal {
  humor: number;
  contrast: number;
  replyability: number;
}

export interface InterestWeights {
  humor: number;
  contrast: number;
  replyability: number;
}

export interface StickerScoreConfig {
  weights: InterestWeights;
  threshold: number;
}

export const DEFAULT_WEIGHTS: InterestWeights = { humor: 0.4, contrast: 0.3, replyability: 0.3 };
export const DEFAULT_THRESHOLD = 0.55;

function clamp(value: number): number {
  return Math.min(1, Math.max(0, Number(value.toFixed(3))));
}

/**
 * 粗打分：没有识图时也能给出 0-1 的三维信号。
 * 有文字/表情标记就加分，方图/小图更像表情包。
 */
export function heuristicSignal(
  meta: ImageMeta,
  text = '',
  summary = '',
  subType = '',
): InterestSignal {
  const joined = `${text} ${summary}`;
  const square = meta.width !== undefined && meta.height !== undefined && meta.width / meta.height >= 0.75 && meta.width / meta.height <= 1.33;
  const stickerHint = subType === '1' || /表情|动画|sticker|emoji|梗图|meme/i.test(joined);

  let humor = 0.25 + (square ? 0.2 : 0) + (stickerHint ? 0.25 : 0);
  let contrast = 0.3 + (square ? 0.15 : 0) + (stickerHint ? 0.1 : 0);
  let replyability = 0.3 + (square ? 0.15 : 0) + (stickerHint ? 0.2 : 0);

  if (/哈哈|笑死|草|乐|绷不住|离谱|搞笑|梗/.test(joined)) humor += 0.35;
  if (/[？?]|但是|居然|竟然|结果|反而|没想到/.test(joined)) contrast += 0.35;
  if (text.trim().length >= 2 && text.trim().length <= 40) replyability += 0.2;
  if (/你|我|这|那|吗|呢|啊/.test(text)) replyability += 0.1;

  return { humor: clamp(humor), contrast: clamp(contrast), replyability: clamp(replyability) };
}

export function weightedScore(signal: InterestSignal, weights: InterestWeights = DEFAULT_WEIGHTS): number {
  return clamp(
    signal.humor * weights.humor +
      signal.contrast * weights.contrast +
      signal.replyability * weights.replyability,
  );
}

export function passesThreshold(score: number, threshold = DEFAULT_THRESHOLD): boolean {
  return score >= threshold;
}
