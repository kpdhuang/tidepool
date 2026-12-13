import type { MemoryRecord } from '../core/types.js';

/**
 * 记忆是「听来的」而不是都她亲历的：注入提示词前标一下是谁说的，
 * 免得她把别人的第一人称（「我是…」「我打算…」）当成自己的经历。
 */
export function describeMemory(record: MemoryRecord): string {
  const text = record.text.trim();
  if (text.length === 0) return text;
  const tags = record.tags;
  const source = record.source;

  const ownerSaid = (value: string): string =>
    value.startsWith('主人') ? value : `主人说过：${value}`;
  // 从别的机器人那边导入的 QQ 记录：都是主人说的话
  if (source.startsWith('surfcore:')) return ownerSaid(text);
  // 规则学习：主人原话
  if (source === 'memory-learn') return ownerSaid(text);
  // 网上查到的
  if (source === 'research' || source === 'web-ingest' || tags.includes('web')) return `网上看到：${text}`;
  // 聊天记录：主人说的 / 群里别人说的
  if (tags.includes('owner') || tags.includes('admin')) return ownerSaid(text);
  if (tags.includes('group')) return `群里有人说过：${text}`;
  if (tags.includes('image')) return `（图片）${text}`;
  // 反思/消化出来的事实本身是陈述句，不套第一人称
  return text;
}
