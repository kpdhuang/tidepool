import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeMemory } from '../src/app/memory-attribution.js';
import type { MemoryRecord } from '../src/core/types.js';

function mem(partial: Partial<MemoryRecord> & { id: string }): MemoryRecord {
  return {
    v: 1,
    text: '默认',
    kind: 'episode',
    tags: [],
    weight: 0.5,
    source: 'x',
    status: 'active',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...partial,
  };
}

test('导入的 QQ 记录和主人原话标成「主人说过」', () => {
  assert.equal(
    describeMemory(mem({ id: 'a', source: 'surfcore:qq:qq-owner', text: '我是芹江肆' })),
    '主人说过：我是芹江肆',
  );
  assert.equal(
    describeMemory(mem({ id: 'b', source: 'tidepool:chat', tags: ['owner', 'private'], text: '我下午不喝咖啡' })),
    '主人说过：我下午不喝咖啡',
  );
});

test('群里别人的话标成「群里有人说过」', () => {
  assert.equal(
    describeMemory(mem({ id: 'c', source: 'tidepool:chat', tags: ['group'], text: '我一个月瘦了20斤' })),
    '群里有人说过：我一个月瘦了20斤',
  );
});

test('网上查到的事实和图片描述各自标注', () => {
  assert.equal(
    describeMemory(mem({ id: 'd', source: 'research', text: 'LM Studio 0.4.30 发布' })),
    '网上看到：LM Studio 0.4.30 发布',
  );
  assert.equal(
    describeMemory(mem({ id: 'e', source: 'memory-compress', tags: ['image'], text: '蓝发女孩插画' })),
    '（图片）蓝发女孩插画',
  );
});

test('反思出来的陈述句不加第一人称', () => {
  assert.equal(
    describeMemory(mem({ id: 'f', source: 'reflect', text: '喜欢玩植物大战僵尸' })),
    '喜欢玩植物大战僵尸',
  );
});
