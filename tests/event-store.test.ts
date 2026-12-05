import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { EventStore, type AgentEvent } from '../src/app/event-store.js';

test('事件以 JSONL 追加并自动补 v/at', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-events-'));
  const file = join(dir, 'events.jsonl');
  const store = new EventStore(file);

  await store.append({ type: 'turn', chatId: 'c1', capability: 'L2', costCny: 0.01 });
  await store.append({ type: 'ignore', chatId: 'c1', reason: 'group-silent' });

  const lines = (await readFile(file, 'utf8')).trim().split('\n');
  assert.equal(lines.length, 2);
  const first = JSON.parse(lines[0] ?? '{}') as AgentEvent;
  assert.equal(first.v, 1);
  assert.equal(first.type, 'turn');
  assert.equal(first.capability, 'L2');
  assertok: assert.ok(typeof first.at === 'string' && first.at.length > 0);
});

test('事件文件超过上限会轮转', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-events-'));
  const file = join(dir, 'events.jsonl');
  const store = new EventStore(file, { maxBytes: 80 });
  await store.append({ type: 'turn', chatId: 'c1', capability: 'L2', costCny: 0.01 });
  await store.append({ type: 'ignore', chatId: 'c1', reason: 'quiet-hours' });
  const rotated = await readFile(`${file}.1`, 'utf8');
  assert.ok(rotated.includes('"type":"turn"'));
  const current = await readFile(file, 'utf8');
  assert.ok(current.includes('"type":"ignore"'));
  await rm(dir, { recursive: true, force: true });
});
