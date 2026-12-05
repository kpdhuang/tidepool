import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SerialScheduler } from '../src/app/serial-scheduler.js';

test('串行执行且排队中的私聊优先', async () => {
  const scheduler = new SerialScheduler();
  const order: string[] = [];
  const slow = () => new Promise<void>((resolve) => setTimeout(resolve, 20));
  const blocker = scheduler.enqueue('g0', 2, async () => { await slow(); order.push('blocker'); });
  const group = scheduler.enqueue('g1', 2, async () => { order.push('group'); });
  const privateTask = scheduler.enqueue('owner', 0, async () => { order.push('private'); });
  await Promise.all([blocker, group, privateTask]);
  assert.deepEqual(order, ['blocker', 'private', 'group']);
});

test('同优先级按到达顺序', async () => {
  const scheduler = new SerialScheduler();
  const order: number[] = [];
  await Promise.all([
    scheduler.enqueue('g1', 2, async () => { order.push(1); }),
    scheduler.enqueue('g2', 2, async () => { order.push(2); }),
    scheduler.enqueue('g3', 2, async () => { order.push(3); }),
  ]);
  assert.deepEqual(order, [1, 2, 3]);
});
