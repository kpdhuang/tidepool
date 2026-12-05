import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mapSurfCoreCard, mapSurfCoreKind, mapSurfCoreRecord } from '../src/memory/map-surfcore.js';

const now = new Date('2026-12-01T00:00:00.000Z');

const sample = {
  id: 'mem_test_1',
  source: 'qq-owner',
  platform: 'qq',
  kind: 'firstMeet',
  title: '最早和主人说话',
  text: '你好呀',
  tags: ['owner', 'first'],
  importance: 100,
  createdAt: '2026-11-05T07:48:49.559Z',
  lastSeenAt: '2026-11-21T09:35:17.269Z',
  groupId: '1000000003',
};

test('基础字段映射正确', () => {
  const record = mapSurfCoreRecord(sample, { now });
  assert.equal(record.v, 1);
  assert.equal(record.id, 'mem_test_1');
  assert.equal(record.text, '你好呀');
  assert.equal(record.kind, 'fact');
  assert.equal(record.weight, 1);
  assert.equal(record.source, 'surfcore:qq:qq-owner');
  assert.equal(record.createdAt, '2026-11-05T07:48:49.559Z');
  assert.equal(record.updatedAt, '2026-11-21T09:35:17.269Z');
  assert.ok(record.tags.includes('group:1000000003'));
  assert.ok(record.tags.includes('kind:firstmeet'));
});

test('kind 映射：未知值落到 episode', () => {
  assert.equal(mapSurfCoreKind('firstMeet'), 'fact');
  assert.equal(mapSurfCoreKind('preference'), 'preference');
  assert.equal(mapSurfCoreKind('slang'), 'meme');
  assert.equal(mapSurfCoreKind('somethingElse'), 'episode');
});

test('importance 越界会被夹住', () => {
  assert.equal(mapSurfCoreRecord({ ...sample, importance: 250 }, { now }).weight, 1);
  assert.equal(mapSurfCoreRecord({ ...sample, importance: -5 }, { now }).weight, 0);
});

test('缺少 text 时退回 title', () => {
  const record = mapSurfCoreRecord({ ...sample, text: '', title: '只有标题' }, { now });
  assert.equal(record.text, '只有标题');
});

test('缺少 id 会抛错', () => {
  assert.throws(() => mapSurfCoreRecord({ ...sample, id: '' }, { now }), /缺少 id/);
});

test('整卡映射并拒绝重复 id', () => {
  const card = { records: [sample, { ...sample, id: 'mem_test_2' }] };
  assert.equal(mapSurfCoreCard(card, { now }).length, 2);
  assert.throws(() => mapSurfCoreCard({ records: [sample, sample] }, { now }), /重复的记忆 id/);
});

test('records 不是数组会抛错', () => {
  assert.throws(() => mapSurfCoreCard({ records: 'nope' }, { now }), /records 数组/);
});
