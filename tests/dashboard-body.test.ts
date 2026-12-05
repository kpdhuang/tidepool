import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AddressInfo } from 'node:net';
import { createDashboardServer } from '../src/dashboard/server.js';
import { BodyRuntime } from '../src/dashboard/body-runtime.js';

test('身体接口：状态 / 意图 / 遥控租约 / 停止', async () => {
  const body = await BodyRuntime.connect('mock');
  const server = createDashboardServer({ root: process.cwd(), body });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;

  await new Promise((resolve) => setTimeout(resolve, 150));
  const state = await (await fetch(`${base}/api/body/state`)).json() as { ok: boolean; backend: string; telemetry: unknown };
  assert.equal(state.ok, true);
  assert.equal(state.backend, 'mock');
  assert.ok(state.telemetry !== null);

  const intent = await (await fetch(`${base}/api/body/intent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: '前进 30 厘米' }),
  })).json() as { ok: boolean };
  assert.equal(intent.ok, true);

  const teleop = await (await fetch(`${base}/api/body/teleop`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ v: 0.1, w: 0, durationMs: 300 }),
  })).json() as { ok: boolean };
  assert.equal(teleop.ok, true);

  // 租约期间 agent 的意图会被拒绝
  const blocked = await (await fetch(`${base}/api/body/intent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ text: '前进 30 厘米', source: 'agent', confirmed: true }),
  })).json() as { ok: boolean; why?: string };
  assert.equal(blocked.ok, false);
  assert.equal(blocked.why, 'teleop-lease');

  const stop = await (await fetch(`${base}/api/body/command`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'stop' }),
  })).json() as { ok: boolean };
  assert.equal(stop.ok, true);

  await new Promise<void>((resolve) => server.close(() => resolve()));
  await body.close();
});

test('未启用身体时 /api/body/state 返回 503', async () => {
  const server = createDashboardServer({ root: process.cwd() });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const response = await fetch(`http://127.0.0.1:${port}/api/body/state`);
  assert.equal(response.status, 503);
  await new Promise<void>((resolve) => server.close(() => resolve()));
});
