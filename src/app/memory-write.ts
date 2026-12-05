import type { Capability, MemoryRecord, Message } from '../core/types.js';
import { classifyOwnerText } from '../memory/classify.js';

/** 太短的寒暄不配占一条记忆；纯标点/表情也不算。 */
export function worthRemembering(text: string): boolean {
  const compact = text.replace(/\s+/g, '');
  if (compact.length < 4) return false;
  return /[\p{L}\p{N}]/u.test(compact);
}

export type SenderRole = 'owner' | 'admin' | 'stranger';

export interface MemoryWriteInput {
  message: Message;
  capability: Capability;
  /** 已经拼好的「主人原话 + 图片说明」 */
  memoryText: string;
  imageDescription: string;
  candidates: readonly MemoryRecord[];
  turnId: string;
  nowIso: string;
  /** 谁说的：主人写 owner，管理员写 admin */
  role?: SenderRole;
}

/**
 * 决定这条要不要进长期记忆，要的话把记录拼好。
 * 私聊只记主人（L2）；群聊记她被叫到/回应过的消息，作为群自己的 episode。
 */
export function buildMemoryRecord(input: MemoryWriteInput): MemoryRecord | null {
  const { message, capability, memoryText, imageDescription, candidates, turnId, nowIso } = input;
  const isGroup = message.chatType === 'group';
  if (!isGroup && capability !== 'L2') return null;
  if (isGroup && capability !== 'L2' && capability !== 'L1' && capability !== 'L0') return null;
  if (!worthRemembering(memoryText)) return null;

  const text = memoryText.slice(0, 500);
  if (candidates.some((record) => record.text === text)) return null;

  const admin = input.role === 'admin';
  const draft =
    capability === 'L2' && !admin
      ? classifyOwnerText(message.text)
      : { kind: 'episode' as const, weight: isGroup ? 0.4 : 0.55 };

  return {
    v: 1,
    id: `mem_${turnId}`,
    text,
    kind: draft.kind,
    tags: [
      ...(capability === 'L2' ? [admin ? 'admin' : 'owner'] : []),
      ...(isGroup ? ['group'] : ['private']),
      `chat:${message.chatId}`,
      'auto',
      ...(imageDescription.length > 0 ? ['image'] : []),
    ],
    weight: imageDescription.length > 0 ? Math.max(draft.weight, 0.55) : draft.weight,
    source: 'tidepool:chat',
    status: 'active',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}
