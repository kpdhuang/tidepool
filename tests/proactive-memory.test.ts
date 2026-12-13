import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickProactiveMemory } from '../src/app/initiative.js';
import type { MemoryRecord } from '../src/core/types.js';

const now = new Date('2026-12-10T00:00:00.000Z');
function mem(partial: Partial<MemoryRecord> & { id: string }): MemoryRecord {
  return {
    v: 1,
    text: '默认',
    kind: 'fact',
    tags: [],
    weight: 0.6,
    source: 'test',
    status: 'active',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...partial,
  };
}

test('主动搭话不重复用刚讲过的记忆', () => {
  const records = [
    mem({ id: 'a', weight: 0.9, createdAt: '2026-11-01T00:00:00.000Z' }),
    mem({ id: 'b', weight: 0.6, createdAt: '2026-12-05T00:00:00.000Z' }),
  ];
  const used = new Map([['a', now.getTime() - 3600_000]]);
  const picked = pickProactiveMemory(records, { now, used, random: () => 0 });
  assert.equal(picked?.id, 'b');
});

test('主动搭话：全用过了就返回 undefined，不乱翻旧事', () => {
  const records = [mem({ id: 'a' }), mem({ id: 'b' })];
  const used = new Map([
    ['a', now.getTime()],
    ['b', now.getTime()],
  ]);
  assert.equal(pickProactiveMemory(records, { now, used }), undefined);
});

test('主动搭话：新的优先（同权重时先挑最近的）', () => {
  const records = [
    mem({ id: 'old', weight: 0.6, createdAt: '2026-11-01T00:00:00.000Z' }),
    mem({ id: 'new', weight: 0.6, createdAt: '2026-12-09T00:00:00.000Z' }),
  ];
  const picked = pickProactiveMemory(records, { now, random: () => 0 });
  assert.equal(picked?.id, 'new');
});
