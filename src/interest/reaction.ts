import { loadProfile, saveProfile } from './profile.js';
import { loadState, saveState } from './state.js';

const NEGATIVE = /不喜欢|无聊|难看|没意思|别发|不好看|不想看|看不懂|没兴趣/;

/** 主人对好奇心消息的即时反应：15 分钟内回复就算 engagement，负向词记为不喜欢。 */
export async function noteCuriosityReaction(
  text: string,
  options: { statePath?: string; profilePath?: string; now?: Date } = {},
): Promise<boolean> {
  const clean = text.trim();
  if (clean.length === 0 || clean.startsWith('!')) return false;
  const now = options.now ?? new Date();
  const state = await loadState(options.statePath);
  if (state.lastSentAt === undefined || state.lastItem === undefined) return false;
  const sentAt = Date.parse(state.lastSentAt);
  if (Number.isNaN(sentAt) || now.getTime() - sentAt > 15 * 60_000) return false;
  if (state.lastReactionAt !== undefined && Date.parse(state.lastReactionAt) >= sentAt) return false;

  const item = state.lastItem;
  const target = (item.category ?? item.tags?.[0] ?? '').trim();
  if (target.length === 0) return false;
  const profile = await loadProfile(options.profilePath);
  const list = NEGATIVE.test(clean) ? profile.dislikes : profile.likes;
  if (!list.some((value) => value.toLowerCase() === target.toLowerCase())) {
    list.push(target);
    profile.updatedAt = now.toISOString();
    await saveProfile(profile, options.profilePath);
  }
  state.lastReactionAt = now.toISOString();
  await saveState(state, options.statePath);
  return true;
}
