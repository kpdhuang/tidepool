import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newId } from '../src/core/ids.js';
import type { MemoryRecord, Message } from '../src/core/types.js';
import { validateMemoryRecord, validateMessage } from '../src/core/validate.js';

const message: Message = {
  v: 1,
  id: 'm_1',
  channel: 'mock',
  chatType: 'private',
  chatId: 'p_1',
  senderId: '1',
  text: 'hi',
  mentions: [],
  at: '2026-12-01T00:00:00.000Z',
};

const memory: MemoryRecord = {
  v: 1,
  id: 'mem_1',
  text: '主人叫嘉豪',
  kind: 'fact',
  tags: ['owner'],
  weight: 0.9,
  source: 'seed',
  status: 'active',
  createdAt: '2026-11-05T07:43:25.700Z',
  updatedAt: '2026-11-05T07:43:25.700Z',
};

test('合法 Message 通过校验', () => {
  assert.deepEqual(validateMessage(message), []);
});

test('Message 缺字段会被拒绝', () => {
  const bad = { ...message, text: undefined };
  assert.notDeepEqual(validateMessage(bad), []);
});

test('Message 时间非法会被拒绝', () => {
  const bad = { ...message, at: 'not-a-date' };
  assert.notDeepEqual(validateMessage(bad), []);
});

test('合法 MemoryRecord 通过校验', () => {
  assert.deepEqual(validateMemoryRecord(memory), []);
});

test('MemoryRecord 权重越界会被拒绝', () => {
  const bad = { ...memory, weight: 1.5 };
  assert.notDeepEqual(validateMemoryRecord(bad), []);
});

test('newId 带前缀且唯一', () => {
  const a = newId('turn');
  const b = newId('turn');
  assert.ok(a.startsWith('turn_'));
  assert.notEqual(a, b);
});
