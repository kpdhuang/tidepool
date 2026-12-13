import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rankMemories, tokenize } from '../src/memory/rank.js';
import type { MemoryRecord } from '../src/core/types.js';

function record(partial: Partial<MemoryRecord> & { id: string }): MemoryRecord {
  return {
    v: 1,
    text: '默认内容',
    kind: 'episode',
    tags: [],
    weight: 0.5,
    source: 'test',
    status: 'active',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...partial,
  };
}

const now = new Date('2026-12-01T00:00:00.000Z');

test('权重高的排前面', () => {
  const ranked = rankMemories(
    [record({ id: 'a', weight: 0.3 }), record({ id: 'b', weight: 0.9 })],
    { limit: 2, now },
  );
  assert.equal(ranked[0]?.id, 'b');
});

test('关键词命中会提升排名', () => {
  const ranked = rankMemories(
    [
      record({ id: 'high', weight: 0.8, text: '今天天气不错' }),
      record({ id: 'match', weight: 0.4, text: '这个电路的电源怎么改' }),
    ],
    { limit: 2, query: '电路 电源', now },
  );
  assert.equal(ranked[0]?.id, 'match');
});

test('limit 与 minWeight 生效', () => {
  const ranked = rankMemories(
    [record({ id: 'a', weight: 0.2 }), record({ id: 'b', weight: 0.9 })],
    { limit: 1, minWeight: 0.5, now },
  );
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0]?.id, 'b');
});

test('类目加成生效', () => {
  const ranked = rankMemories(
    [
      record({ id: 'episode', kind: 'episode', weight: 0.6 }),
      record({ id: 'skill', kind: 'skill', weight: 0.5 }),
    ],
    { limit: 2, now, kindBonus: { skill: 0.2 } },
  );
  assert.equal(ranked[0]?.id, 'skill');
});

test('中文按二元组分词', () => {
  const tokens = tokenize('电路设计');
  assert.ok(tokens.includes('电路'));
  assert.ok(tokens.includes('设计'));
});

test('excludeIds：最近用过的先避开', () => {
  const ranked = rankMemories(
    [
      record({ id: 'used', weight: 0.9 }),
      record({ id: 'fresh', weight: 0.5 }),
    ],
    { limit: 2, now, excludeIds: ['used'] },
  );
  assert.deepEqual(ranked.map((item) => item.id), ['fresh']);
});

test('新鲜度：新记录比同权重的旧记录靠前', () => {
  const ranked = rankMemories(
    [
      record({ id: 'old', weight: 0.6, updatedAt: '2026-11-01T00:00:00.000Z' }),
      record({ id: 'new', weight: 0.6, updatedAt: '2026-12-01T00:00:00.000Z' }),
    ],
    { limit: 2, now },
  );
  assert.equal(ranked[0]?.id, 'new');
});
