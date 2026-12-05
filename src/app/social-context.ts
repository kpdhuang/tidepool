/** 把「关系 + 场合 + 边界」算成一个给策略层的 SocialContext。 */
import type { Message } from '../core/types.js';
import type { SocialContext } from '../policy/types.js';
import type { RelationStore } from './relations.js';
import { detectOccasion, type OccasionLine } from './occasion.js';
import { hasSensitiveTopic } from './boundary.js';

export interface SocialContextInput {
  message: Message;
  now: Date;
  /** 例会时区，默认 Asia/Shanghai */
  timezone?: string;
  /** 最近几句（含当前这条） */
  lines: readonly OccasionLine[];
  relations?: RelationStore;
}

export async function buildSocialContext(input: SocialContextInput): Promise<SocialContext> {
  const timezone = input.timezone ?? 'Asia/Shanghai';
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', hour12: false }).format(input.now),
  );
  const occasion = detectOccasion(input.lines, input.now.getTime(), hour);
  const social: SocialContext = {
    occasion: occasion.kind,
    sensitive: hasSensitiveTopic(input.message.text),
  };
  if (input.relations !== undefined) {
    social.groupFamiliarity = await input.relations.groupFamiliarity(input.message.chatId);
    social.senderFamiliarity = await input.relations.senderFamiliarity(input.message.chatId, input.message.senderId);
    social.silenceRegret = await input.relations.silenceRegret(input.message.chatId);
  }
  return social;
}
