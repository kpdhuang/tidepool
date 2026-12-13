import type { ChatType, MemoryRecord } from '../core/types.js';

/**
 * 记忆的可见范围：
 * - 私聊写入的记忆（owner/manual/consolidated）只在私聊可见；
 * - 群里学到的（group）留在该群文件里，只有 fact/preference 抬进总记忆时会带 shared；
 * - shared 表示「各群和私聊都能看到」。
 */
export function isSharedMemory(record: Pick<MemoryRecord, 'tags'>): boolean {
  return record.tags.includes('shared');
}

export function isGroupMemory(record: Pick<MemoryRecord, 'tags'>): boolean {
  return record.tags.includes('group');
}

/** 群聊里只能看到群来源/已共享的记忆，私聊内容一律不带出去。 */
export function visibleMemories(
  records: readonly MemoryRecord[],
  chatType: ChatType,
): MemoryRecord[] {
  if (chatType !== 'group') return [...records];
  return records.filter((record) => isSharedMemory(record) || isGroupMemory(record));
}


/**
 * 按说话人角色决定可见记忆：
 * - 主人：全部
 * - 管理员：除主人私密外的都可见（共享、群、自己聊过的）
 * - 陌生人：只看到共享
 */
export function visibleForRole(
  records: readonly MemoryRecord[],
  chatType: ChatType,
  role: 'owner' | 'admin' | 'stranger',
  chatId: string,
): MemoryRecord[] {
  if (chatType === 'group') return visibleMemories(records, 'group');
  if (role === 'owner') return [...records];
  if (role === 'admin') {
    return records.filter(
      (record) => !record.tags.includes('owner') || record.tags.includes(`chat:${chatId}`),
    );
  }
  return records.filter((record) => record.tags.includes('shared'));
}


/**
 * 通道级隔离：私聊只读自己的/owner/shared，群只读本群/shared，互不串。
 * `allowPrivate`（聊天模式）为 true 时，群聊也能读私聊来源的记忆，做到双向互通；
 * 安全模式下保持隔离。
 */
export function visibleForChannel(
  records: readonly MemoryRecord[],
  message: { chatType: ChatType; chatId: string },
  role: 'owner' | 'admin' | 'stranger',
  allowPrivate = false,
): MemoryRecord[] {
  const chatTag = `chat:${message.chatId}`;
  const groupTag = `group:${message.chatId}`;
  const privateVisible = (record: MemoryRecord): boolean =>
    record.tags.includes('private') ||
    record.tags.includes('owner') ||
    record.tags.includes(chatTag) ||
    record.tags.includes('shared');
  const groupVisible = (record: MemoryRecord): boolean =>
    record.tags.includes('group') ||
    record.tags.includes(groupTag) ||
    record.tags.includes('shared');
  const scoped =
    message.chatType === 'private'
      ? records.filter(
          (record) => !record.tags.some((tag) => tag.startsWith('group:')) && privateVisible(record),
        )
      : records.filter((record) => groupVisible(record) || (allowPrivate && privateVisible(record)));
  if (role === 'owner') return scoped;
  if (role === 'admin') {
    return scoped.filter((record) => !record.tags.includes('owner') || record.tags.includes(chatTag));
  }
  return scoped.filter((record) => record.tags.includes('shared'));
}
