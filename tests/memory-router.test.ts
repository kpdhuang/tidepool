import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { JsonStorage } from '../src/adapters/storage-json.js';
import { MemoryRouter } from '../src/app/memory-router.js';
import type { MemoryRecord, MemoryKind } from '../src/core/types.js';

function record(id: string, kind: MemoryKind, text: string): MemoryRecord {
  return {
    v: 1,
    id,
    text,
    kind,
    tags: ['group', 'chat:g1'],
    weight: kind === 'fact' ? 0.7 : 0.4,
    source: 'test',
    status: 'active',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
}

test('群记忆：写入群文件，事实提升到总记忆，其他群可见', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-router-'));
  const global = new JsonStorage(join(dir, 'memory.json'));
  const router = new MemoryRouter({
  openStore: (file) => new JsonStorage(file), global, groupDir: join(dir, 'groups') });

  await router.append('g1', record('m1', 'episode', '群里说晚上打嘎啦嘛'));
  await router.append('g1', record('m2', 'fact', '嘎啦嘛是一个游戏'));
  const secret = record('m3', 'episode', '这是私密的事');
  secret.tags = ['private', 'chat:g1'];
  await router.append('g1', secret);

  const local = await router.query('g1', { limit: 10, minWeight: 0 });
  assert.equal(local.length, 3);

  const shared = await global.query({ limit: 10, minWeight: 0 });
  assert.equal(shared.length, 1);
  assert.equal(shared[0]?.kind, 'fact');
  assert.ok(shared[0]?.tags.includes('shared'));

  // 各群互通：另一个群也能看到 g1 的 episode 和提升的事实
  const other = await router.query('g2', { limit: 10, minWeight: 0 });
  assert.equal(other.length, 2);
  assert.ok(other.some((item) => item.text === '嘎啦嘛是一个游戏'));
  assert.ok(other.some((item) => item.text === '群里说晚上打嘎啦嘛'));
  assert.ok(!other.some((item) => item.text === '这是私密的事'));

  const asOwner = await router.query('g2', { limit: 10, minWeight: 0 }, { allowPrivate: true });
  assert.ok(asOwner.some((item) => item.text === '这是私密的事'));

  await rm(dir, { recursive: true, force: true });
});
