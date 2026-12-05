import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dayKey, hourInZone } from '../src/core/time.js';

test('日界按北京时间切', () => {
  assert.equal(dayKey(new Date('2026-11-30T16:30:00.000Z')), '2026-12-01');
  assert.equal(dayKey(new Date('2026-11-30T15:30:00.000Z')), '2026-11-30');
});

test('其他时区也正确，且反复调用结果一致（复用 formatter）', () => {
  const instant = new Date('2026-12-01T20:30:00.000Z');
  assert.equal(dayKey(instant, 'UTC'), '2026-12-01');
  assert.equal(dayKey(instant, 'Asia/Shanghai'), '2026-12-02');
  assert.equal(dayKey(instant, 'America/New_York'), '2026-12-01');
  for (let i = 0; i < 50; i += 1) {
    assert.equal(dayKey(instant, 'Asia/Shanghai'), '2026-12-02');
  }
});

test('小时按指定时区取', () => {
  const instant = new Date('2026-12-01T20:30:00.000Z');
  assert.equal(hourInZone(instant, 'UTC'), 20);
  assert.equal(hourInZone(instant, 'Asia/Shanghai'), 4);
});
