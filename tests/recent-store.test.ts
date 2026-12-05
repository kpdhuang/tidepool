import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { RecentStore, RECENT_TTL_MS } from '../src/app/recent-store.js';

test('短期记录落盘再读回', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-recent-'));
  const store = new RecentStore({ dir });
  await store.save('1000000003', [
    { at: 1, who: '名乃', text: '今天好热' },
    { at: 2, self: true, text: '热就开空调' },
  ]);
  const loaded = await store.load('1000000003', 3);
  assert.deepEqual(
    loaded.map((line) => [line.who ?? null, line.self === true, line.text]),
    [
      ['名乃', false, '今天好热'],
      [null, true, '热就开空调'],
    ],
  );
});

test('超过 TTL 的旧记录读不回来', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-recent-'));
  const store = new RecentStore({ dir });
  await store.save('c', [{ at: 0, who: '名乃', text: '昨天的话' }]);
  const loaded = await store.load('c', RECENT_TTL_MS + 1);
  assert.deepEqual(loaded, []);
});

test('超过上限只留最新的', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-recent-'));
  const store = new RecentStore({ dir, limit: 2 });
  await store.save('c', [
    { at: 1, text: '一' },
    { at: 2, text: '二' },
    { at: 3, text: '三' },
  ]);
  const loaded = await store.load('c', 3);
  assert.deepEqual(loaded.map((line) => line.text), ['二', '三']);
});

test('文件坏了就当没有，不抛', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-recent-'));
  const store = new RecentStore({ dir });
  await writeFile(join(dir, 'c.json'), '{坏掉');
  assert.deepEqual(await store.load('c'), []);
});

test('会话 id 里的奇怪字符不会逃出目录', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-recent-'));
  const store = new RecentStore({ dir });
  await store.save('../evil', [{ at: 1, text: 'hi' }]);
  const loaded = await store.load('../evil', 1);
  assert.equal(loaded.length, 1);
});
