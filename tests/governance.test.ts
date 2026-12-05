import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allow, defer, deny, enforceTimeMode, isAllowed } from '../src/core/governance.js';
import { SlidingWindow } from '../src/core/rate-window.js';
import { inQuietHours } from '../src/core/quiet-hours.js';

test('defer 只在可延迟模式成立，实时模式降级为拒绝', () => {
  const waiting = defer(5_000, 'chat-gap');
  const social = enforceTimeMode(waiting, { timeMode: 'deferrable', origin: 'owner' });
  assert.equal(social.outcome, 'defer');

  const body = enforceTimeMode(waiting, { timeMode: 'realtime', origin: 'agent' });
  assert.equal(body.outcome, 'deny');
  if (body.outcome === 'deny') assert.equal(body.reason, 'no-wait-realtime');
});

test('硬例外优先于拒绝，但只有调用方声明时才存在', () => {
  const stopped = enforceTimeMode(deny('battery-low'), { timeMode: 'realtime', origin: 'owner', hardException: true });
  assert.equal(stopped.outcome, 'allow');
  assert.equal(stopped.outcome === 'allow' && stopped.hard, true);
  assert.equal(isAllowed(stopped), true);

  const normal = enforceTimeMode(deny('battery-low'), { timeMode: 'realtime', origin: 'owner' });
  assert.equal(normal.outcome, 'deny');
});

test('allow 不受时间模式影响', () => {
  assert.equal(enforceTimeMode(allow(), { timeMode: 'realtime', origin: 'agent' }).outcome, 'allow');
});

test('滑动窗口按时间淘汰', () => {
  const window = new SlidingWindow(1_000);
  window.record(0);
  window.record(900);
  assert.equal(window.count(900), 2);
  assert.equal(window.count(1_600), 1);
});

test('静默时段跨午夜', () => {
  const at = (iso: string): number => new Date(iso).getTime();
  assert.equal(inQuietHours(at('2026-12-06T02:00:00+08:00'), { from: '23:30', to: '07:30' }), true);
  assert.equal(inQuietHours(at('2026-12-06T12:00:00+08:00'), { from: '23:30', to: '07:30' }), false);
});

test('纯数组窗口计数', async () => {
  const { countInWindow } = await import('../src/core/rate-window.js');
  assert.equal(countInWindow([0, 500, 900], 1_600, 1_000), 1);
  assert.equal(countInWindow([], 1_600, 1_000), 0);
});
