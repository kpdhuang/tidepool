import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseAck, parseEvent, parseHello, serializeCommand } from '../src/core/body-contract.js';
import { createBody } from '../src/adapters/body-factory.js';
import { MockBody } from '../src/adapters/body-mock.js';

const helloFrame = {
  type: 'hello',
  v: 1,
  kind: 'rdk-x3',
  id: 'rdk-01',
  caps: ['move', 'speak', 'bogus-cap'],
  limits: { maxSpeed: 0.5, maxTurn: 1.5, maxDurationMs: 3000, telemetryHz: 20 },
  sensors: ['imu', 'ultrasonic'],
};

test('hello 能解析，未知能力被丢掉', () => {
  const hello = parseHello(helloFrame);
  assert.ok(hello !== undefined);
  assert.equal(hello.kind, 'rdk-x3');
  assert.deepEqual(hello.caps, ['move', 'speak']);
  assert.equal(hello.limits.telemetryHz, 20);
});

test('契约版本不匹配或字段缺失时拒绝', () => {
  assert.equal(parseHello({ ...helloFrame, v: 2 }), undefined);
  assert.equal(parseHello({ ...helloFrame, type: 'other' }), undefined);
  assert.equal(parseHello({ ...helloFrame, limits: { maxSpeed: 0.5 } }), undefined);
  assert.equal(parseHello(null), undefined);
  assert.equal(parseHello('hello'), undefined);
});

test('ack 解析保留否决原因', () => {
  assert.deepEqual(parseAck({ type: 'ack', id: 'c1', ok: true }), { id: 'c1', ok: true });
  assert.deepEqual(parseAck({ type: 'ack', id: 'c2', ok: false, why: 'low-battery' }), {
    id: 'c2',
    ok: false,
    why: 'low-battery',
  });
  assert.equal(parseAck({ type: 'ack', id: 'c3' }), undefined);
});

test('事件解析：遥测 / 感知 / 故障', () => {
  const telemetry = parseEvent({
    type: 'telemetry',
    batteryPct: 82,
    speed: 0.2,
    pose: { x: 1, y: 2, yaw: 0.5 },
    tempC: 40,
  });
  assert.ok(telemetry !== undefined);
  assert.equal(telemetry.type, 'telemetry');

  const percept = parseEvent({
    type: 'percept',
    obstacles: [{ angle: 0, distanceM: 1.2 }, { angle: 1, distanceM: 2.4 }, { bad: true }],
  });
  assert.ok(percept !== undefined);
  assert.equal(percept.type, 'percept');
  assert.equal(percept.obstacles.length, 2, '坏数据点要丢掉而不是整条丢弃');

  const fault = parseEvent({ type: 'fault', code: 'estop' });
  assert.ok(fault !== undefined);
  assert.equal(fault.type, 'fault');
});

test('命令序列化会带上 id', () => {
  const wire = serializeCommand('cmd-7', { type: 'move', v: 0.1, w: 0, durationMs: 500 });
  assert.equal(wire['id'], 'cmd-7');
  assert.equal(wire['type'], 'move');
  assert.equal(wire['v'], 0.1);
});

test('工厂：mock 可用，未知目标直接报错', () => {
  const mock = createBody('mock');
  assert.ok(mock instanceof MockBody);
  assert.throws(() => createBody('serial:/dev/ttyUSB0'), /不认识的身体目标/u);
});

test('模拟体：握手、正常动作、超长动作被拒', async () => {
  const body = new MockBody({ limits: { maxDurationMs: 1_000 } });
  const hello = await body.connect();
  assert.equal(hello.kind, 'mock');
  assert.ok(hello.caps.includes('move'));

  const ok = await body.send({ type: 'move', v: 0.2, w: 0, durationMs: 500 });
  assert.equal(ok.ok, true);

  const tooLong = await body.send({ type: 'move', v: 0.2, w: 0, durationMs: 2_000 });
  assert.equal(tooLong.ok, false);
  assert.equal(tooLong.why, 'duration-too-long');

  const stopped = await body.send({ type: 'stop' });
  assert.equal(stopped.ok, true);
  await body.close();
});

test('模拟体：低电量时身体否决执行', async () => {
  const body = new MockBody({ batteryPct: 10 });
  await body.connect();
  const ack = await body.send({ type: 'move', v: 0.2, w: 0, durationMs: 500 });
  assert.equal(ack.ok, false);
  assert.equal(ack.why, 'low-battery');
  await body.close();
});

test('模拟体：遥测按频率上报，电量会下降', async () => {
  const body = new MockBody({ limits: { telemetryHz: 20 } });
  const seen: number[] = [];
  body.onEvent((event) => {
    if (event.type === 'telemetry') seen.push(event.batteryPct);
  });
  await body.connect();
  await body.send({ type: 'move', v: 0.4, w: 0, durationMs: 1_000 });
  await new Promise<void>((resolve) => setTimeout(resolve, 600));
  await body.close();
  assert.ok(seen.length >= 2, `应至少收到 2 帧遥测，实际 ${seen.length}`);
  const last = seen[seen.length - 1];
  assert.ok(last !== undefined && last < 100, '电量应该下降');
});

test('模拟体：撞到障碍会停并报事件', async () => {
  const body = new MockBody({ wallM: 0.15, limits: { telemetryHz: 20 } });
  const events: string[] = [];
  body.onEvent((event) => {
    if (event.type === 'event') events.push(event.kind);
  });
  await body.connect();
  await body.send({ type: 'move', v: 0.4, w: 0, durationMs: 2_000 });
  await new Promise<void>((resolve) => setTimeout(resolve, 800));
  await body.close();
  assert.ok(events.includes('bump'), `应有 bump 事件，实际 ${events.join(',')}`);
});
