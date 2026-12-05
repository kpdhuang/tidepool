import type { OpsContext, OpsResult } from './context.js';

export async function memes(ctx: OpsContext): Promise<OpsResult> {
  const stats = await ctx.deps.stickers?.stats();
  const text =
    stats === undefined
      ? '表情包模块未配置。'
      : stats.count === 0
        ? '库里还没有表情包。'
        : `表情包：${stats.count} 张\n标签：${stats.tags.join(' / ') || '无'}\n平均兴趣：${stats.avgScore.toFixed(2)}`;
  return { ok: true, text };
}

export async function meme(ctx: OpsContext, tag: string): Promise<OpsResult> {
  const sticker = await ctx.deps.stickers?.pickRandom(tag);
  if (sticker === null || sticker === undefined) {
    return {
      ok: false,
      text: tag.length > 0 ? `没有「${tag}」的表情包。` : '库里还没有表情包。',
    };
  }
  return {
    ok: true,
    text: '喏',
    images: [{ url: sticker.url, file: sticker.file }],
  };
}
