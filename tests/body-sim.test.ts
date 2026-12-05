import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SimWorld } from '../src/sim/world.js';

function run(world: SimWorld, seconds: number, hz = 20): void {
  const dt = 1 / hz;
  for (let i = 0; i < Math.round(seconds * hz); i += 1) world.step(dt);
}

test('前进 0.3 米：运动学闭环落在误差内', () => {
  const world = new SimWorld({ width: 4, height: 3 });
  const startX = world.x;
  assert.equal(world.command({ type: 'move', v: 0.15, w: 0, durationMs: 2_000 }).ok, true);
  run(world, 2.2);
  assert.ok(Math.abs(world.x - startX - 0.3) < 0.02, `实际走了 ${(world.x - startX).toFixed(3)}m`);
});

test('原地转 90 度：yaw 接近 π/2', () => {
  const world = new SimWorld({ width: 4, height: 3 });
  assert.equal(world.command({ type: 'move', v: 0, w: 0.6, durationMs: 2_571 }).ok, true);
  run(world, 2.7);
  assert.ok(Math.abs(world.yaw - Math.PI / 2) < 0.06, `yaw=${world.yaw.toFixed(3)}`);
});

test('撞墙会停并上报 bump 事件', () => {
  const world = new SimWorld({ width: 4, height: 3, obstacles: [{ x: 0.8, y: 0, w: 0.1, h: 3 }] });
  world.command({ type: 'move', v: 0.3, w: 0, durationMs: 5_000 });
  let bumped = false;
  for (let i = 0; i < 200; i += 1) {
    for (const event of world.step(0.05)) if (event.kind === 'bump') bumped = true;
    if (bumped) break;
  }
  assert.equal(bumped, true);
  assert.ok(world.x < 0.8, `撞墙后 x=${world.x}`);
  assert.equal(world.speed, 0);
});

test('低电量时身体否决移动', () => {
  const world = new SimWorld({ width: 4, height: 3, batteryPct: 10 });
  const result = world.command({ type: 'move', v: 0.1, w: 0, durationMs: 500 });
  assert.equal(result.ok, false);
  assert.equal(result.why, 'low-battery');
});

test('感知射线会随距离缩短', () => {
  const world = new SimWorld({ width: 4, height: 3, obstacles: [{ x: 1.5, y: 0, w: 0.1, h: 3 }] });
  const before = world.percept().obstacles.find((o) => o.angle === 0)?.distanceM ?? 0;
  world.command({ type: 'move', v: 0.2, w: 0, durationMs: 1_000 });
  run(world, 1.1);
  const after = world.percept().obstacles.find((o) => o.angle === 0)?.distanceM ?? 0;
  assert.ok(after < before, `感知距离应从 ${before} 缩短，实际 ${after}`);
});
