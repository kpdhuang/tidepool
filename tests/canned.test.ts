import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { CANNED, nextCannedIndex, pickCanned } from '../src/app/canned.js';

test('轮换不重复，直到用完一轮', () => {
  const state = { index: {} as Record<string, number> };
  const pool = CANNED.defer ?? [];
  const seen: string[] = [];
  for (let i = 0; i < pool.length; i += 1) {
    const idx = nextCannedIndex('defer', state);
    state.index.defer = idx;
    seen.push(pool[idx] ?? '');
  }
  assert.equal(new Set(seen).size, seen.length);
  assert.equal(nextCannedIndex('defer', state), 0);
});

test('每个池子都有至少 3 条变体', () => {
  for (const [kind, pool] of Object.entries(CANNED)) {
    assert.ok(pool.length >= 3, kind);
    assert.ok(pool.every((text) => text.length > 0));
  }
});

test('未知类型返回空串，不抛错', async () => {
  assert.equal(await pickCanned('nope'), '');
});

test('状态文件坏成 {} / null / 非法下标时退回第一条', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-canned-'));
  const path = join(dir, 'canned.json');
  const first = CANNED.defer?.[0] ?? '';

  await writeFile(path, '{}');
  assert.equal(await pickCanned('defer', { statePath: path }), first);

  await writeFile(path, JSON.stringify({ index: { defer: '2' } }));
  assert.equal(await pickCanned('defer', { statePath: path }), first);

  await writeFile(path, 'null');
  assert.equal(await pickCanned('defer', { statePath: path }), first);
});
