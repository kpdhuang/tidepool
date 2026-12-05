import type { Capability, ChatType, MemoryKind, MemoryRecord, Message } from './types.js';

const CHAT_TYPES: readonly ChatType[] = ['private', 'group'];
const MEMORY_KINDS: readonly MemoryKind[] = ['fact', 'episode', 'preference', 'skill', 'meme'];
const CAPABILITIES: readonly Capability[] = ['L0', 'L1', 'L2', 'L3'];

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown, max = 4096): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max;
}

/**
 * 契约校验：与 contracts/*.schema.json 一一对应。
 * 校验失败返回错误列表，成功返回空数组。
 */
export function validateMessage(value: unknown): string[] {
  const errors: string[] = [];
  if (!isObject(value)) return ['message 必须是对象'];

  if (value['v'] !== 1) errors.push('v 必须为 1');
  if (!isNonEmptyString(value['id'], 128)) errors.push('id 必须是非空字符串');
  if (value['channel'] !== 'qq' && value['channel'] !== 'mock') errors.push('channel 必须是 qq 或 mock');
  if (!CHAT_TYPES.includes(value['chatType'] as ChatType)) errors.push('chatType 必须是 private 或 group');
  if (!isNonEmptyString(value['chatId'], 64)) errors.push('chatId 必须是非空字符串');
  if (!isNonEmptyString(value['senderId'], 64)) errors.push('senderId 必须是非空字符串');
  if (typeof value['text'] !== 'string') errors.push('text 必须是字符串');
  if (!Array.isArray(value['mentions']) || !value['mentions'].every((m) => typeof m === 'string')) {
    errors.push('mentions 必须是字符串数组');
  }
  if (!isNonEmptyString(value['at'], 64) || Number.isNaN(Date.parse(value['at'] as string))) {
    errors.push('at 必须是 ISO-8601 时间字符串');
  }
  return errors;
}

export function validateMemoryRecord(value: unknown): string[] {
  const errors: string[] = [];
  if (!isObject(value)) return ['memory 必须是对象'];

  if (value['v'] !== 1) errors.push('v 必须为 1');
  if (!isNonEmptyString(value['id'], 128)) errors.push('id 必须是非空字符串');
  if (!isNonEmptyString(value['text'], 8192)) errors.push('text 必须是非空字符串');
  if (!MEMORY_KINDS.includes(value['kind'] as MemoryKind)) errors.push('kind 非法');
  if (!Array.isArray(value['tags']) || !value['tags'].every((t) => typeof t === 'string')) {
    errors.push('tags 必须是字符串数组');
  }
  const weight = value['weight'];
  if (typeof weight !== 'number' || weight < 0 || weight > 1) errors.push('weight 必须在 0..1');
  if (!isNonEmptyString(value['source'], 512)) errors.push('source 必须是非空字符串');
  if (value['status'] !== 'active' && value['status'] !== 'archived') errors.push('status 非法');
  if (!isNonEmptyString(value['createdAt'], 64) || Number.isNaN(Date.parse(value['createdAt'] as string))) {
    errors.push('createdAt 非法');
  }
  if (!isNonEmptyString(value['updatedAt'], 64) || Number.isNaN(Date.parse(value['updatedAt'] as string))) {
    errors.push('updatedAt 非法');
  }
  return errors;
}

export function assertMessage(value: unknown): asserts value is Message {
  const errors = validateMessage(value);
  if (errors.length > 0) throw new Error(`Message 契约校验失败: ${errors.join('; ')}`);
}

export function assertMemoryRecord(value: unknown): asserts value is MemoryRecord {
  const errors = validateMemoryRecord(value);
  if (errors.length > 0) throw new Error(`MemoryRecord 契约校验失败: ${errors.join('; ')}`);
}

export function isCapability(value: unknown): value is Capability {
  return CAPABILITIES.includes(value as Capability);
}
