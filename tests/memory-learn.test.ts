import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractQuickFacts, learnFromOwnerTurn } from '../src/app/memory-learn.js';
import type { MemoryRecord, Message } from '../src/core/types.js';

test('提取主人的偏好和事实', () => {
  const facts = extractQuickFacts('我喜欢喝美式，记住我晚上不喝咖啡');
  assert.ok(facts.some((fact) => fact.kind === 'preference' && fact.text.includes('美式')));
  assert.ok(facts.some((fact) => fact.text.includes('晚上不喝咖啡')));
});

test('问句不学习', () => {
  assert.deepEqual(extractQuickFacts('我喜欢什么来着？'), []);
  assert.deepEqual(extractQuickFacts('你喜欢猫吗'), []);
});

test('幂等：同一条事实不重复写', async () => {
  const records: MemoryRecord[] = [];
  const storage = {
    name: 'fake',
    async append(record: MemoryRecord) { records.push(record); },
    async query() { return records; },
    async get() { return null; },
  };
  const message = {
    v: 1, id: 'm1', channel: 'mock', chatType: 'private', chatId: '1001',
    senderId: '1', text: '我喜欢喝美式', mentions: [], at: new Date().toISOString(),
  } as Message;
  const now = '2026-12-03T00:00:00.000Z';
  assert.equal(await learnFromOwnerTurn(storage, message, now), 1);
  assert.equal(await learnFromOwnerTurn(storage, message, now), 0);
  assert.equal(records[0]?.kind, 'preference');
  assert.ok(records[0]?.tags.includes('private'));
});
