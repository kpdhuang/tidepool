import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ChatQueues } from '../src/app/chat-queues.js';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

test('同一会话按顺序，不同会话并行', async () => {
  const queues = new ChatQueues(2);
  const order: string[] = [];

  const a1 = queues.run('a', async () => {
    order.push('a1-start');
    await sleep(30);
    order.push('a1-end');
  });
  const a2 = queues.run('a', async () => {
    order.push('a2-start');
  });
  const b1 = queues.run('b', async () => {
    order.push('b1-start');
  });

  await Promise.all([a1, a2, b1]);
  assert.deepEqual(order.slice(0, 2), ['a1-start', 'b1-start']);
  assert.ok(order.indexOf('a1-end') < order.indexOf('a2-start'));
});

test('并发上限生效，超出的排队', async () => {
  const queues = new ChatQueues(1);
  let peak = 0;
  const task = async () => {
    peak = Math.max(peak, queues.running);
    await sleep(10);
  };
  await Promise.all([queues.run('a', task), queues.run('b', task), queues.run('c', task)]);
  assert.equal(peak, 1);
});

test('任务抛错不会卡住后面的消息', async () => {
  const queues = new ChatQueues(1);
  let done = false;
  await queues.run('a', async () => {
    throw new Error('boom');
  });
  await queues.run('a', async () => {
    done = true;
  });
  assert.equal(done, true);
});
