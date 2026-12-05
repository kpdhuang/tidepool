import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { JsonStorage } from '../src/adapters/storage-json.js';
import type { MemoryRecord } from '../src/core/types.js';

function record(id: string, weight: number, text = id): MemoryRecord {
  const at = '2026-12-01T00:00:00.000Z';
  return {
    v: 1,
    id,
    text,
    kind: 'episode',
    tags: [],
    weight,
    source: 'test',
    status: 'active',
    createdAt: at,
    updatedAt: at,
  };
}

test('写入再读回，按 id 覆盖', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-store-'));
  const storage = new JsonStorage(join(dir, 'memory.json'));
  await storage.append(record('a', 0.5, '第一版'));
  await storage.append(record('a', 0.7, '第二版'));
  const all = await storage.query({ limit: 10 });
  assert.equal(all.length, 1);
  assert.equal(all[0]?.text, '第二版');
});

test('别的进程改了文件，缓存会失效', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-store-'));
  const file = join(dir, 'memory.json');
  const storage = new JsonStorage(file);
  await storage.append(record('a', 0.5));

  // 模拟外部写入（比如 weekly / decay CLI）
  const doc = JSON.parse(await readFile(file, 'utf8')) as { records: MemoryRecord[] };
  doc.records.push(record('b', 0.6, '外面写进来的'));
  await writeFile(file, JSON.stringify(doc, null, 2));

  const all = await storage.query({ limit: 10 });
  assert.deepEqual(all.map((r) => r.id).sort(), ['a', 'b']);
});

test('并发写入不会互相覆盖', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-store-'));
  const storage = new JsonStorage(join(dir, 'memory.json'));
  await Promise.all(Array.from({ length: 20 }, (_, index) => storage.append(record(`r${index}`, 0.5))));
  const all = await storage.query({ limit: 100 });
  assert.equal(all.length, 20);
});

test('prune：丢掉太弱的、按上限裁掉最弱的', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-store-'));
  const storage = new JsonStorage(join(dir, 'memory.json'));
  for (let index = 0; index < 10; index += 1) {
    await storage.append(record(`r${index}`, 0.1 + index * 0.05));
  }
  const removed = await storage.prune({ maxRecords: 4, minWeight: 0.2 });
  const left = await storage.query({ limit: 100 });
  assert.equal(left.length, 4);
  assert.ok(removed >= 6);
  assert.ok(left.every((r) => r.weight >= 0.2));
  // 留下的应该是权重最高的那几条
  assert.deepEqual(left.map((r) => r.id).sort(), ['r7', 'r8', 'r9', 'r6'].sort());
});

test('没有文件时是空库', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-store-'));
  const storage = new JsonStorage(join(dir, 'nope.json'));
  assert.deepEqual(await storage.query({ limit: 5 }), []);
});
