import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readDelayMs, splitReply, typingDelayMs } from '../src/app/humanizer.js';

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
  assert.ok(typingDelayMs('长'.repeat(500)) <= 1500);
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
