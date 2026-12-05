import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Threads, cutTailByGap } from '../src/app/thread.js';

const line = (at: number, text: string) => ({ at, text });

test('私聊按空闲切线程', () => {
  const lines = [line(0, 'a'), line(1000, 'b'), line(20 * 60_000, 'c'), line(21 * 60_000, 'd')];
  const tail = cutTailByGap(lines, 10 * 60_000);
  assert.deepEqual(tail.map((l) => l.text), ['c', 'd']);
});

test('@ 锚定线程会过期关闭', () => {
  const threads = new Threads();
  threads.open('g1', 1_000, [line(900, '前文')]);
  assert.ok(threads.active('g1', 2_000, 5_000) !== undefined);
  assert.equal(threads.active('g1', 10_000, 5_000), undefined);
});
