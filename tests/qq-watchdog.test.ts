import assert from 'node:assert/strict';
import { test } from 'node:test';
import { emptyState, shouldRestart, MAX_RESTARTS_PER_DAY } from '../src/app/qq-watchdog.js';

const NOW = Date.parse('2026-12-10T04:00:00.000Z');
const TODAY = '2026-12-10';

test('看门狗：失败不到 3 次不重启', () => {
  assert.equal(shouldRestart({ ...emptyState(), failures: 2 }, NOW), false);
  assert.equal(shouldRestart({ ...emptyState(), failures: 3 }, NOW), true);
});

test('看门狗：45 分钟冷却内不重复重启', () => {
  const state = { failures: 5, lastRestartAt: new Date(NOW - 10 * 60_000).toISOString(), restarts: [] };
  assert.equal(shouldRestart(state, NOW), false);
  const later = { ...state, lastRestartAt: new Date(NOW - 46 * 60_000).toISOString() };
  assert.equal(shouldRestart(later, NOW), true);
});

test('看门狗：本地日最多重启 2 次（不按 UTC 跨日）', () => {
  // NOW = 12-10 12:00 CST；当天 07:05 / 08:35 CST = 23:05Z / 00:35Z（跨 UTC 日，但同一天）
  const restarts = ['2026-12-09T23:05:00.000Z', '2026-12-10T00:35:00.000Z'];
  assert.equal(shouldRestart({ failures: 9, restarts }, NOW), false);
  assert.equal(MAX_RESTARTS_PER_DAY, 2);
  // 昨天的不计入今天
  assert.equal(shouldRestart({ failures: 9, restarts: ['2026-12-09T04:00:00.000Z'] }, NOW), true);
});

test('看门狗：重启两次仍没救回来就标记人工，不再重启', () => {
  assert.equal(shouldRestart({ failures: 9, restarts: [], stuckRestarts: 1 }, NOW), true);
  assert.equal(shouldRestart({ failures: 9, restarts: [], stuckRestarts: 2 }, NOW), false);
});

test('夜间断网窗口：23:00–07:00', async () => {
  const { inSleepWindow } = await import('../src/app/qq-watchdog.js');
  const at = (iso: string): boolean => inSleepWindow(new Date(iso));
  // 北京时间 23:30 / 03:00 / 06:59 在窗口内；07:00 / 22:59 / 中午 不在
  assert.equal(at('2026-12-10T15:30:00.000Z'), true); // 23:30 CST
  assert.equal(at('2026-12-09T19:00:00.000Z'), true); // 03:00 CST
  assert.equal(at('2026-12-09T22:59:00.000Z'), true); // 06:59 CST
  assert.equal(at('2026-12-09T23:00:00.000Z'), false); // 07:00 CST
  assert.equal(at('2026-12-10T14:59:00.000Z'), false); // 22:59 CST
  assert.equal(at('2026-12-10T04:00:00.000Z'), false); // 12:00 CST
});
