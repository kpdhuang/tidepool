/**
 * 身体端口：行为层只通过这里和"身体"打交道。
 *
 * 设计原则（和换板子有关的那几条）：
 *   1. 未知能力要能降级：握手时告诉脑子「我会什么」，脑子不许假设。
 *   2. 实时闭环不在这里：本端口只发「意图」，PID/急停都在 MCU。
 *   3. 身体可以否决：低电、倾斜、急停按下时返回 ok=false，脑子必须接受。
 *   4. 契约版本化：换板子只换适配器，不动行为层。
 */

/** 身体能做的事。脑子按 caps 决定要不要用某个能力。 */
export type BodyCapability = 'move' | 'look' | 'speak' | 'express' | 'light' | 'perceive';

export interface BodyLimits {
  /** m/s */
  maxSpeed: number;
  /** rad/s */
  maxTurn: number;
  /** 单次动作最长多久，防止脑子忘了喊停 */
  maxDurationMs: number;
  /** 遥测频率 */
  telemetryHz: number;
}

/** 握手：身体先自报家门。 */
export interface BodyHello {
  v: 1;
  /** 设备名，例如 'rdk-x3' / 'esp32-c3' / 'mock' */
  kind: string;
  /** 设备实例 id */
  id: string;
  caps: BodyCapability[];
  limits: BodyLimits;
  /** 传感器清单：ultrasonic / imu / camera / mic ... */
  sensors: string[];
}

export type BodyCommand =
  | { type: 'move'; v: number; w: number; durationMs: number; reason?: string }
  | { type: 'look'; pan: number; tilt: number; durationMs?: number }
  | { type: 'speak'; text: string; tone?: string; interrupt?: boolean }
  | { type: 'express'; emotion: string; intensity?: number }
  | { type: 'light'; rgb: [number, number, number]; pattern?: string }
  | { type: 'stop'; reason?: string };

export interface BodyAck {
  /** 对应命令的 id */
  id: string;
  ok: boolean;
  /** 被否决的原因：low-battery / tilted / estopped / unsupported / timeout */
  why?: string;
}

export interface BodyPose {
  x: number;
  y: number;
  /** rad */
  yaw: number;
}

export type BodyEvent =
  | {
      type: 'telemetry';
      batteryPct: number;
      pose: BodyPose;
      /** 当前线速度 m/s */
      speed: number;
      tempC?: number;
      /** 倾斜角，用于自平衡/防翻车 */
      tiltDeg?: number;
    }
  | { type: 'event'; kind: 'bump' | 'pickup' | 'fall' | 'button' | 'wake'; detail?: string }
  | { type: 'percept'; obstacles: Array<{ angle: number; distanceM: number }>; faces?: number }
  | { type: 'fault'; code: string; detail?: string };

export interface BodyPort {
  /** 连接并拿到能力清单；连不上要抛错，不要静默降级成空对象。 */
  connect(): Promise<BodyHello>;
  /** 发一条意图，等身体确认。超时按失败处理，不要假装成功。 */
  send(command: BodyCommand): Promise<BodyAck>;
  /** 订阅遥测/事件；返回取消订阅函数。 */
  onEvent(handler: (event: BodyEvent) => void): () => void;
  close(): Promise<void>;
}

/** 身体不支持某个能力时，行为层该怎么降级。 */
export function hasCapability(hello: BodyHello, capability: BodyCapability): boolean {
  return hello.caps.includes(capability);
}
