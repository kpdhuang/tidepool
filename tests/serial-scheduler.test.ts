import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SerialScheduler } from '../src/app/serial-scheduler.js';

test('私聊不会被别的会话的长任务堵住', async () => {
  const scheduler = new SerialScheduler();
  const started: string[] = [];
  let blockerDone = false;

  const blocker = scheduler.enqueue('g0', 2, async () => {
    started.push('blocker');
    await new Promise<void>((resolve) => setTimeout(resolve, 40));
    blockerDone = true;
  });
  const privateTask = scheduler.enqueue('owner', 0, async () => {
    started.push('private');
    assert.equal(blockerDone, false, '私聊不该等别的会话跑完');
  });

  await Promise.all([blocker, privateTask]);
  assert.deepEqual(started, ['blocker', 'private']);
  assert.equal(blockerDone, true);
});

test('同一会话严格串行', async () => {
  const scheduler = new SerialScheduler();
  const order: string[] = [];
  let firstDone = false;

  await Promise.all([
    scheduler.enqueue('c1', 0, async () => {
      order.push('a-start');
      await new Promise<void>((resolve) => setTimeout(resolve, 30));
      firstDone = true;
      order.push('a-end');
    }),
    scheduler.enqueue('c1', 0, async () => {
      assert.equal(firstDone, true, '同一会话的第二条必须等第一条结束');
      order.push('b');
    }),
  ]);

  assert.deepEqual(order, ['a-start', 'a-end', 'b']);
});

test('塞满时私聊直接插队，不等低优先级', async () => {
  const scheduler = new SerialScheduler(1);
  const order: string[] = [];
  const slow = () => new Promise<void>((resolve) => setTimeout(resolve, 20));

  const blocker = scheduler.enqueue('g0', 2, async () => {
    await slow();
    order.push('blocker');
  });
  const group = scheduler.enqueue('g1', 2, async () => {
    order.push('group');
  });
  const privateTask = scheduler.enqueue('owner', 0, async () => {
    order.push('private');
  });

  await Promise.all([blocker, group, privateTask]);
  // 私聊有保留通道：blocker 还在跑它就已经执行完了
  assert.deepEqual(order, ['private', 'blocker', 'group']);
});

test('同优先级按到达顺序', async () => {
  const scheduler = new SerialScheduler(1);
  const order: number[] = [];
  await Promise.all([
    scheduler.enqueue('g1', 2, async () => {
      order.push(1);
    }),
    scheduler.enqueue('g2', 2, async () => {
      order.push(2);
    }),
    scheduler.enqueue('g3', 2, async () => {
      order.push(3);
    }),
  ]);
  assert.deepEqual(order, [1, 2, 3]);
});

test('私聊不受并发上限约束，排满也能立刻跑', async () => {
  const scheduler = new SerialScheduler(1);
  const order: string[] = [];
  let release: (() => void) | undefined;

  const blocker = scheduler.enqueue('g0', 2, () => {
    order.push('group-start');
    return new Promise<void>((resolve) => {
      release = () => {
        order.push('group-end');
        resolve();
      };
    });
  });
  const privateTask = scheduler.enqueue('owner', 0, async () => {
    order.push('private');
  });

  await privateTask;                       // 私聊不等 group 释放
  assert.deepEqual(order, ['group-start', 'private']);

  release?.();
  await blocker;
  assert.deepEqual(order, ['group-start', 'private', 'group-end']);
});
