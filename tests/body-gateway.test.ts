import assert from 'node:assert/strict';
import { test } from 'node:test';
import { WsBody } from '../src/adapters/body-ws.js';
import { SimGateway } from '../src/sim/gateway.js';

test('仿真网关：握手 / 命令 ack / 遥测事件', async () => {
  const gateway = new SimGateway({ port: 0, width: 4, height: 3, telemetryHz: 20 });
  const port = await gateway.listen();
  const body = new WsBody({ url: `ws://127.0.0.1:${port}` });
  const telemetry: number[] = [];
  body.onEvent((event) => {
    if (event.type === 'telemetry') telemetry.push(event.pose.x);
  });
  const hello = await body.connect();
  assert.equal(hello.kind, 'sim');
  const ack = await body.send({ type: 'move', v: 0.2, w: 0, durationMs: 400 });
  assert.equal(ack.ok, true);
  await new Promise((resolve) => setTimeout(resolve, 250));
  assert.ok(telemetry.length > 0, '应该收到遥测');
  const first = telemetry[0] ?? 0;
  const last = telemetry[telemetry.length - 1] ?? 0;
  assert.ok(last > first, `车应该在动：${first} -> ${last}`);
  await body.close();
  await gateway.close();
});
