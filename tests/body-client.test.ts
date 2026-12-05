import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BodyClient } from '../src/app/body-client.js';

const statePayload = {
  ok: true,
  backend: 'mock',
  hello: { kind: 'mock', id: 'mock-body', limits: { maxSpeed: 0.4, maxDurationMs: 5000 } },
  telemetry: { batteryPct: 82, speed: 0, pose: { x: 0.2, y: 0, yaw: 0 }, at: 1 },
  percept: { obstacles: [{ angle: 0, distanceM: 1.5 }] },
  governor: { lastHour: 1, lastDay: 3 },
  log: [{ at: 1, kind: 'command', detail: 'move', ok: true }],
};

function fakeFetch(calls: Array<{ url: string; body?: unknown }>): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, ...(typeof init?.body === 'string' ? { body: JSON.parse(init.body) } : {}) });
    if (url.endsWith('/api/body/state')) return new Response(JSON.stringify(statePayload), { status: 200 });
    return new Response(JSON.stringify({ ok: true, ack: { id: 'a', ok: true } }), { status: 200 });
  }) as typeof fetch;
}

test('state / summary 能整理出身体在场摘要', async () => {
  const client = new BodyClient('http://127.0.0.1:8090', fakeFetch([]));
  const summary = await client.summary();
  assert.ok(summary !== undefined);
  assert.match(summary, /mock/);
  assert.match(summary, /82%/);
  assert.match(summary, /1\.5m/);
});

test('intent / stop 发到对应接口', async () => {
  const calls: Array<{ url: string; body?: unknown }> = [];
  const client = new BodyClient('http://127.0.0.1:8090', fakeFetch(calls));
  const result = await client.intent('前进 30 厘米', 'agent', true);
  assert.equal(result?.ok, true);
  assert.ok(calls[0]?.url.endsWith('/api/body/intent'));
  assert.deepEqual(calls[0]?.body, { text: '前进 30 厘米', source: 'agent', confirmed: true });
  await client.stop();
  assert.ok(calls[1]?.url.endsWith('/api/body/command'));
});

test('身体服务挂了返回 undefined，不抛错', async () => {
  const client = new BodyClient('http://127.0.0.1:9', (async () => {
    throw new Error('down');
  }) as unknown as typeof fetch);
  assert.equal(await client.state(), undefined);
  assert.equal(await client.summary(), undefined);
});
