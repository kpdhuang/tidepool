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
