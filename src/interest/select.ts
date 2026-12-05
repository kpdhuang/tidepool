import type { ContentItem } from './types.js';
import type { InterestProfile } from './profile.js';

function textOf(item: ContentItem): string {
  return [item.title, item.description ?? '', item.category ?? '', ...(item.tags ?? [])]
    .join(' ')
    .toLowerCase();
}

/** 兴趣匹配分：喜欢加分、不喜欢扣分；没有正分就不主动推。 */
export function scoreItem(item: ContentItem, profile: InterestProfile): number {
  const text = textOf(item);
  let score = 0;
  for (const like of profile.likes) {
    const term = like.trim().toLowerCase();
    if (term.length > 0 && text.includes(term)) score += 3;
  }
  for (const dislike of profile.dislikes) {
    const term = dislike.trim().toLowerCase();
    if (term.length > 0 && text.includes(term)) score -= 6;
  }
  if ((item.views ?? 0) >= 1_000_000) score += 0.5;
  if ((item.durationSeconds ?? 0) >= 60 && (item.durationSeconds ?? 0) <= 1800) score += 0.3;
  return score;
}

export function pickItem(
  items: readonly ContentItem[],
  profile: InterestProfile,
  seen: readonly string[],
): ContentItem | null {
  const seenSet = new Set(seen);
  const scored = items
    .filter((item) => !seenSet.has(item.id))
    .map((item) => ({ item, score: scoreItem(item, profile) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || (b.item.views ?? 0) - (a.item.views ?? 0));
  return scored[0]?.item ?? null;
}
