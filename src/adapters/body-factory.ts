/**
 * 身体工厂：行为层只调用 createBody()，换板子不改调用方。
 *
 * 加一个新身体（例如 ESP32 直连串口）只需要：
 *   1. 写一个实现 BodyPort 的适配器
 *   2. 在这里加一个分支
 */
import { MockBody } from './body-mock.js';
import { WsBody } from './body-ws.js';
import type { BodyPort } from '../ports/body.js';

/**
 * 目标写法：
 *   mock                  内存模拟体（无硬件）
 *   mock:low-battery      电量 20% 的模拟体，用来演示"身体否决"
 *   ws://host:port        WebSocket 网关（地瓜派 / ROS 桥）
 */
export function createBody(target: string): BodyPort {
  if (target === 'mock') return new MockBody();
  if (target === 'mock:low-battery') return new MockBody({ batteryPct: 10 });
  if (target.startsWith('ws://') || target.startsWith('wss://')) return new WsBody({ url: target });
  throw new Error(`不认识的身体目标：${target}（支持 mock / mock:low-battery / ws://host:port）`);
}
