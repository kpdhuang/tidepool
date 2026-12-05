import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { DeferQueue } from '../src/app/defer-queue.js';

test('入队、列出、标记发送', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'defer-'));
  const queue = new DeferQueue(join(dir, 'q.jsonl'));
  const item = await queue.enqueue({ chatId: 'c1', text: '为什么服务会掉线' });
  assert.equal(item.status, 'pending');
  assert.equal((await queue.pending()).length, 1);

  await queue.mark(item.id, 'sent');
  assert.equal((await queue.pending()).length, 0);
  await rm(dir, { recursive: true, force: true });
});

test('超过时限的积压会作废', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'defer-'));
  const queue = new DeferQueue(join(dir, 'q.jsonl'));
  await queue.enqueue({ chatId: 'c1', text: '旧问题', at: new Date(Date.now() - 20 * 3_600_000).toISOString() });
  const expired = await queue.expire(new Date(), 720);
  assert.equal(expired, 1);
  await rm(dir, { recursive: true, force: true });
});
