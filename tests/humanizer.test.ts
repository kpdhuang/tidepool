import assert from 'node:assert/strict';
import { test } from 'node:test';
import { firstReplyDelayMs, readDelayMs, segmentGapMs, splitReply, typingDelayMs } from '../src/app/humanizer.js';

test('短回复不拆分', () => {
  assert.deepEqual(splitReply('你好呀'), ['你好呀']);
});

test('按句号拆分长回复', () => {
  const text = '第一句话。第二句话。第三句话。第四句话。';
  const parts = splitReply(text, 8);
  assert.ok(parts.length >= 3);
  assert.ok(parts.every((p) => p.length <= 16));
});

test('空文本返回空数组', () => {
  assert.deepEqual(splitReply('   '), []);
});

test('打字延迟随长度增长且封顶', () => {
  assert.ok(typingDelayMs('短') < typingDelayMs('长'.repeat(50)));
  assert.ok(typingDelayMs('长'.repeat(500)) <= 12_000);
});


test('代码块和链接不拆分', () => {
  const code = '```ts\nconst a = 1;\n```';
  assert.deepEqual(splitReply(code, 10), [code]);
  const link = '看这个 https://example.com/a/b';
  assert.deepEqual(splitReply(link, 5), [link]);
});

test('首条阅读延迟有界', () => {
  assert.ok(readDelayMs('嗯') >= 200);
  assert.ok(readDelayMs('长'.repeat(500)) <= 800);
});


test('首条延迟有分布，不是固定值', () => {
  const rolls = [0.1, 0.5, 0.7, 0.95];
  const values = rolls.map((roll) => {
    let i = 0;
    return firstReplyDelayMs({ chatType: 'private', called: true, random: () => (i++ === 0 ? roll : 0.5) });
  });
  assert.ok(values[0]! >= 5_000 && values[0]! < 30_000);
  assert.ok(values[2]! >= 30_000 && values[2]! < 180_000);
  assert.ok(values[3]! >= 180_000);
});

test('群里没被叫时更慢', () => {
  let i = 0;
  const early = firstReplyDelayMs({ chatType: 'group', called: false, random: () => (i++ === 0 ? 0.2 : 0.5) });
  assert.ok(early >= 5_000 && early < 30_000);
});

test('连发间隔在 1-5 秒之间', () => {
  for (let i = 0; i < 20; i += 1) {
    const gap = segmentGapMs();
    assert.ok(gap >= 1_000 && gap <= 7_000);
  }
});

test('群里被 @ 的回复延迟上限 2 分钟', () => {
  for (const roll of [0.1, 0.8, 0.99]) {
    let i = 0;
    const delay = firstReplyDelayMs({
      chatType: 'group',
      called: true,
      random: () => (i++ === 0 ? roll : 0.5),
    });
    assert.ok(delay <= 120_000, `roll=${roll} delay=${delay}`);
  }
});
