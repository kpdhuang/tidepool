import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BodyGovernor, DEFAULT_BODY_GOVERNOR, type BodyGateResult } from '../src/app/body-governor.js';
import type { BodyHello } from '../src/ports/body.js';

const hello: BodyHello = {
  v: 1,
  kind: 'mock',
  id: 'mock-1',
  caps: ['move', 'look'],
  limits: { maxSpeed: 0.3, maxTurn: 1, maxDurationMs: 3000, telemetryHz: 10 },
  sensors: ['imu'],
};

const at = (iso: string): number => new Date(iso).getTime();
const reasonOf = (result: BodyGateResult): string | undefined => (result.ok ? undefined : result.reason);

test('stop 永远放行：低电/遥控租约/静默都不挡', () => {
  const governor = new BodyGovernor(DEFAULT_BODY_GOVERNOR, () => at('2026-12-06T02:00:00+08:00'));
  governor.grantTeleop();
  const result = governor.gate({ type: 'stop' }, { hello, batteryPct: 5, source: 'agent' });
  assert.equal(result.ok, true);
});

test('agent 未确认 / 静默时段 / 低电都会被拒', () => {
  const quietNow = at('2026-12-06T02:00:00+08:00');
  const governor = new BodyGovernor(DEFAULT_BODY_GOVERNOR, () => quietNow);
  const move = { type: 'move', v: 0.1, w: 0, durationMs: 500 } as const;

  assert.equal(governor.gate(move, { hello, source: 'agent' }).ok, false);
  assert.equal(reasonOf(governor.gate(move, { hello, source: 'agent', confirmed: true })), 'quiet-hours');
  assert.equal(reasonOf(governor.gate({ ...move }, { hello, source: 'owner', batteryPct: 10 })), 'battery-low');
});

test('遥控租约期间拒绝 agent，但主人自己可以动', () => {
  const now = at('2026-12-06T12:00:00+08:00');
  const governor = new BodyGovernor(DEFAULT_BODY_GOVERNOR, () => now);
  governor.grantTeleop();
  const move = { type: 'move', v: 0.1, w: 0, durationMs: 500 } as const;
  assert.equal(reasonOf(governor.gate(move, { hello, source: 'agent', confirmed: true })), 'teleop-lease');
  assert.equal(governor.gate(move, { hello, source: 'owner' }).ok, true);
});

test('move 参数会被限幅，超时长被截断而不是拒绝', () => {
  const now = at('2026-12-06T12:00:00+08:00');
  const governor = new BodyGovernor(DEFAULT_BODY_GOVERNOR, () => now);
  const result = governor.gate(
    { type: 'move', v: 9, w: 9, durationMs: 99_000 },
    { hello, source: 'owner' },
  );
  assert.equal(result.ok, true);
  if (result.ok && result.command.type === 'move') {
    assert.equal(result.command.v, hello.limits.maxSpeed);
    assert.equal(result.command.w, hello.limits.maxTurn);
    assert.equal(result.command.durationMs, Math.min(hello.limits.maxDurationMs, DEFAULT_BODY_GOVERNOR.maxDurationMs));
  }
});

test('每小时次数到顶后拒绝', () => {
  const now = at('2026-12-06T12:00:00+08:00');
  const governor = new BodyGovernor({ ...DEFAULT_BODY_GOVERNOR, hourlyLimit: 2 }, () => now);
  const move = { type: 'move', v: 0.1, w: 0, durationMs: 200 } as const;
  assert.equal(governor.gate(move, { hello, source: 'owner' }).ok, true);
  assert.equal(governor.gate(move, { hello, source: 'owner' }).ok, true);
  assert.equal(reasonOf(governor.gate(move, { hello, source: 'owner' })), 'hourly-limit');
});

test('内核视角：stop 是硬例外，evaluate 返回 allow(hard)', () => {
  const governor = new BodyGovernor(DEFAULT_BODY_GOVERNOR, () => 0);
  governor.grantTeleop();
  const verdict = governor.evaluate({ type: 'stop' }, { hello, batteryPct: 1, source: 'agent' });
  assert.equal(verdict.outcome, 'allow');
  assert.equal(verdict.outcome === 'allow' && verdict.hard, true);
});
