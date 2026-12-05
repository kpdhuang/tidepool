import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatBodyState, runBodyCommand } from '../src/app/body-commands.js';
import type { BodyClient, BodyState } from '../src/app/body-client.js';

const state: BodyState = {
  ok: true,
  backend: 'mock',
  telemetry: { batteryPct: 87, speed: 0, pose: { x: 0.3, y: 0.1, yaw: 0 }, at: 1 },
  percept: { obstacles: [{ angle: 0, distanceM: 1.2 }] },
  governor: { lastHour: 2, lastDay: 4 },
  log: [{ at: 1, kind: 'command', detail: 'move', ok: false, why: 'teleop-lease' }],
};

function client(overrides: Partial<BodyClient> = {}): BodyClient {
  return {
    state: async () => state,
    stop: async () => ({ ok: true }),
    intent: async () => ({ ok: true }),
    ...overrides,
  } as unknown as BodyClient;
}

test('身体状态格式化为中文', () => {
  assert.match(formatBodyState(state), /mock 在线/);
  assert.match(formatBodyState(state), /电量 87%/);
  assert.match(formatBodyState(state), /前方 1\.2m/);
});

test('!body 指令：status / stop / why / intent', async () => {
  assert.match(await runBodyCommand(client(), ''), /身体 mock 在线/);
  assert.equal(await runBodyCommand(client(), '停'), '停了。');
  assert.match(await runBodyCommand(client(), 'why'), /遥控中/);
  assert.equal(await runBodyCommand(client(), '前进 30 厘米'), '好，动了。');
});

test('身体连不上时给出可读提示', async () => {
  const broken = client({ state: async () => undefined, intent: async () => undefined });
  assert.equal(await runBodyCommand(broken, 'status'), '身体连不上');
  assert.equal(await runBodyCommand(broken, '前进'), '身体连不上');
});
