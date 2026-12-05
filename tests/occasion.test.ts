import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detectOccasion } from '../src/app/occasion.js';

const now = Date.parse('2026-12-06T12:00:00+08:00');
const line = (who: string, text: string, offsetMs = 0): { who: string; text: string; at: number } => ({
  who,
  text,
  at: now - offsetMs,
});

test('场合：两个人带火药味 → argument', () => {
  const occasion = detectOccasion(
    [line('a', '你闭嘴', 20_000), line('b', '你有病吧', 10_000), line('a', '无语', 5_000)],
    now,
    12,
  );
  assert.equal(occasion.kind, 'argument');
});

test('场合：连续笑 → banter', () => {
  const occasion = detectOccasion([line('a', '哈哈哈哈哈', 20_000), line('b', '笑死我了', 10_000)], now, 12);
  assert.equal(occasion.kind, 'banter');
});

test('场合：最近没人说话 → cold', () => {
  assert.equal(detectOccasion([], now, 12).kind, 'cold');
});

test('场合：深夜 → late', () => {
  assert.equal(detectOccasion([line('a', '在吗', 1_000)], now, 2).kind, 'late');
});

test('场合：普通聊天 → normal', () => {
  const occasion = detectOccasion([line('a', '今天吃什么', 20_000), line('b', '随便', 10_000)], now, 12);
  assert.equal(occasion.kind, 'normal');
});
