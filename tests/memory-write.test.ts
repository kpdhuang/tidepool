import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildMemoryRecord, worthRemembering } from '../src/app/memory-write.js';
import type { MemoryRecord, Message } from '../src/core/types.js';

const owner = '1000000001';

function message(partial: Partial<Message> = {}): Message {
  return {
    v: 1,
    id: 'm',
    channel: 'mock',
    chatType: 'private',
    chatId: owner,
    senderId: owner,
    text: '我想养一只猫',
    mentions: [],
    at: '2026-12-01T00:00:00.000Z',
    ...partial,
  };
}

function build(overrides: Partial<Parameters<typeof buildMemoryRecord>[0]> = {}) {
  return buildMemoryRecord({
    message: message(),
    capability: 'L2',
    memoryText: '我想养一只猫',
    imageDescription: '',
    candidates: [],
    turnId: 't1',
    nowIso: '2026-12-01T00:00:00.000Z',
    ...overrides,
  });
}

test('太短的寒暄不算记忆', () => {
  assert.equal(worthRemembering('嗯'), false);
  assert.equal(worthRemembering('好的'), false);
  assert.equal(worthRemembering('。。。'), false);
  assert.equal(worthRemembering('我想养一只猫'), true);
});

test('主人私聊正常内容会写成记忆', () => {
  const record = build();
  assert.ok(record);
  assert.equal(record.id, 'mem_t1');
  assert.equal(record.text, '我想养一只猫');
  assert.ok(record.tags.includes('owner'));
  assert.equal(record.source, 'tidepool:chat');
});

test('群聊写群 episode；私聊低能力、短句、重复不写', () => {
  const group = build({ message: message({ chatType: 'group', chatId: 'g' }) });
  assert.ok(group);
  assert.equal(group.kind, 'episode');
  assert.ok(group.tags.includes('group'));
  assert.equal(build({ capability: 'L0' }), null);
  assert.equal(build({ memoryText: '嗯' }), null);
  const existing = [{ text: '我想养一只猫' } as MemoryRecord];
  assert.equal(build({ candidates: existing }), null);
});

test('带图片说明时权重抬高并打 image 标签', () => {
  const record = build({ memoryText: '看这个\n[图片] 一只猫', imageDescription: '一只猫' });
  assert.ok(record);
  assert.ok(record.weight >= 0.55);
  assert.ok(record.tags.includes('image'));
});
