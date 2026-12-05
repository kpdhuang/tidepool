/**
 * 身体联调工具：连上身体，打印握手/遥测/事件，并做一次动作演示。
 *
 * 用法：
 *   node dist/src/cli/robot.js                      # 默认 mock，跑 5 秒
 *   node dist/src/cli/robot.js mock 10              # 模拟体跑 10 秒
 *   node dist/src/cli/robot.js mock:low-battery     # 演示"身体否决执行"
 *   node dist/src/cli/robot.js ws://127.0.0.1:8765  # 连地瓜派网关
 */
import { createBody } from '../adapters/body-factory.js';
import type { BodyEvent } from '../ports/body.js';

const target = process.argv[2] ?? 'mock';
const seconds = Number(process.argv[3] ?? '5');

function stamp(): string {
  return new Date().toISOString().slice(11, 19);
}

function log(line: string): void {
  console.log(`${stamp()} ${line}`);
}

const body = createBody(target);

try {
  const hello = await body.connect();
  log(`连上 ${hello.kind} (${hello.id}) caps=[${hello.caps.join(',')}] sensors=[${hello.sensors.join(',')}]`);
  log(
    `限制 maxSpeed=${hello.limits.maxSpeed} maxTurn=${hello.limits.maxTurn} maxDuration=${hello.limits.maxDurationMs}ms @${hello.limits.telemetryHz}Hz`,
  );

  let lastTelemetry = 0;
  let lastPercept = 0;
  const unsubscribe = body.onEvent((event: BodyEvent) => {
    const now = Date.now();
    if (event.type === 'telemetry' && now - lastTelemetry >= 1_000) {
      lastTelemetry = now;
      log(
        `遥测 电量=${event.batteryPct}% 位置=(${event.pose.x},${event.pose.y}) yaw=${event.pose.yaw} 速度=${event.speed}`,
      );
      return;
    }
    if (event.type === 'percept' && now - lastPercept >= 2_000) {
      lastPercept = now;
      const nearest = event.obstacles[0];
      if (nearest !== undefined) log(`感知 最近障碍 ${nearest.distanceM}m`);
      return;
    }
    if (event.type === 'event') {
      log(`事件 ${event.kind}${event.detail === undefined ? '' : ` (${event.detail})`}`);
      return;
    }
    if (event.type === 'fault') {
      log(`故障 ${event.code}${event.detail === undefined ? '' : ` (${event.detail})`}`);
    }
  });

  // 1) 正常动作
  const moving = await body.send({ type: 'move', v: 0.2, w: 0.1, durationMs: 1_200, reason: 'demo' });
  log(`move -> ${moving.ok ? '接受' : `被拒(${moving.why ?? 'unknown'})`}`);

  // 2) 超时长的动作：身体应该否决
  const tooLong = await body.send({
    type: 'move',
    v: 0.2,
    w: 0,
    durationMs: hello.limits.maxDurationMs + 1_000,
    reason: 'demo-too-long',
  });
  log(`超长动作 -> ${tooLong.ok ? '接受（不应该）' : `被拒(${tooLong.why ?? 'unknown'})`}`);

  // 这里刻意不 unref：演示期间需要事件循环活着，否则进程会提前退出
  await new Promise<void>((resolve) => {
    setTimeout(resolve, Math.max(1, seconds) * 1_000);
  });

  const stopped = await body.send({ type: 'stop', reason: 'demo-end' });
  log(`stop -> ${stopped.ok ? '已停' : `失败(${stopped.why ?? 'unknown'})`}`);
  unsubscribe();
  await body.close();
  process.exit(0);
} catch (error) {
  console.error(`连不上身体：${error instanceof Error ? error.message : String(error)}`);
  await body.close().catch(() => undefined);
  process.exit(1);
}
