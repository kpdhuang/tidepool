import { addInterest, loadProfile } from '../../interest/profile.js';
import type { OpsContext, OpsResult } from './context.js';

export async function interest(
  ctx: OpsContext,
  kind: 'like' | 'dislike',
  term: string,
): Promise<OpsResult> {
  if (term.length === 0) return { ok: false, text: `用法：!${kind} <关键词>` };
  await addInterest(kind, term, ctx.deps.interestsPath ?? 'data/interests.json');
  return { ok: true, text: `${kind === 'like' ? '喜欢' : '不喜欢'}「${term}」，记下了。` };
}

export async function interests(ctx: OpsContext): Promise<OpsResult> {
  const profile = await loadProfile(ctx.deps.interestsPath ?? 'data/interests.json');
  return {
    ok: true,
    text: `喜欢：${profile.likes.join(' / ') || '无'}\n不喜欢：${profile.dislikes.join(' / ') || '无'}`,
  };
}
