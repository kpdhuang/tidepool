/**
 * 无硬件仿真身体：起一个 WebSocket 网关，供 dashboard / WsBody / 测试连接。
 *
 *   node dist/src/cli/body-sim.js --port 8765
 *   node dist/src/cli/body-sim.js --port 8765 --wall 1.5 --battery 10
 */
import { SimGateway } from '../sim/gateway.js';

const args = process.argv.slice(2);
function flag(name: string, fallback?: string): string | undefined {
  const index = args.indexOf(`--${name}`);
  if (index === -1) return fallback;
  return args[index + 1] ?? fallback;
}

const port = Number(flag('port', '8765'));
const host = flag('host', '127.0.0.1') ?? '127.0.0.1';
const battery = Number(flag('battery', '100'));
const wall = flag('wall');
const obstacles = wall === undefined ? [] : [{ x: Number(wall), y: 0, w: 0.1, h: 3 }];

const gateway = new SimGateway({ host, port, batteryPct: battery, obstacles, width: 4, height: 3 });
const actual = await gateway.listen();
console.log(`[body-sim] ws://${host}:${actual}  障碍=${obstacles.length}  电量=${battery}%`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    void gateway.close().then(() => process.exit(0));
  });
}
