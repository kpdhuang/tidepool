/**
 * 模拟身体：没有硬件时用它跑通行为层。
 *
 * 它不是"假的什么都不做"——会真的积分位姿、耗电、撞墙报警，
 * 这样行为层的降级和否决逻辑在没板子的时候也能被测到。
 */
import { nextCommandId } from '../core/body-contract.js';
import type {
  BodyAck,
  BodyCapability,
  BodyCommand,
  BodyEvent,
  BodyHello,
  BodyLimits,
  BodyPort,
} from '../ports/body.js';

export interface MockBodyOptions {
  kind?: string;
  id?: string;
  batteryPct?: number;
  limits?: Partial<BodyLimits>;
  /** 障碍面在正前方多少米 */
  wallM?: number;
  now?: () => number;
}

const DEFAULT_LIMITS: BodyLimits = {
  maxSpeed: 0.4,
  maxTurn: 1.2,
  maxDurationMs: 5_000,
  telemetryHz: 10,
};

export class MockBody implements BodyPort {
  readonly hello: BodyHello;
  private batteryPct: number;
  private readonly wallM: number;
  private readonly now: () => number;
  private handlers = new Set<(event: BodyEvent) => void>();
  private timer: NodeJS.Timeout | undefined;
  private connected = false;
  private seq = 0;
  private x = 0;
  private y = 0;
  private yaw = 0;
  private speed = 0;
  private turn = 0;
  private movingUntil = 0;
  private bumped = false;

  constructor(options: MockBodyOptions = {}) {
    const limits: BodyLimits = { ...DEFAULT_LIMITS, ...options.limits };
    this.batteryPct = options.batteryPct ?? 100;
    this.wallM = options.wallM ?? 3;
    this.now = options.now ?? (() => Date.now());
    this.hello = {
      v: 1,
      kind: options.kind ?? 'mock',
      id: options.id ?? 'mock-body',
      caps: ['move', 'look', 'speak', 'express', 'light', 'perceive'],
      limits,
      sensors: ['ultrasonic', 'imu', 'camera', 'mic'],
    };
  }

  async connect(): Promise<BodyHello> {
    if (!this.connected) {
      this.connected = true;
      const period = Math.max(20, Math.round(1_000 / this.hello.limits.telemetryHz));
      this.timer = setInterval(() => this.tick(), period);
      this.timer.unref();
    }
    return this.hello;
  }

  async send(command: BodyCommand): Promise<BodyAck> {
    const id = nextCommandId('mock', ++this.seq);
    if (!this.connected) return { id, ok: false, why: 'not-connected' };
    // 急停不受能力清单约束：哪怕身体只剩电机，也必须能停
    if (command.type === 'stop') {
      this.speed = 0;
      this.turn = 0;
      this.movingUntil = 0;
      return { id, ok: true };
    }

    if (!this.hello.caps.includes(command.type as BodyCapability)) {
      return { id, ok: false, why: 'unsupported' };
    }

    if (command.type === 'move') {
      if (this.batteryPct < 15) return { id, ok: false, why: 'low-battery' };
      if (command.durationMs > this.hello.limits.maxDurationMs) {
        return { id, ok: false, why: 'duration-too-long' };
      }
      const speed = Math.max(-this.hello.limits.maxSpeed, Math.min(this.hello.limits.maxSpeed, command.v));
      const turn = Math.max(-this.hello.limits.maxTurn, Math.min(this.hello.limits.maxTurn, command.w));
      this.speed = speed;
      this.turn = turn;
      this.movingUntil = this.now() + command.durationMs;
      return { id, ok: true };
    }

    // look / speak / express / light：模拟体直接接受
    return { id, ok: true };
  }

  onEvent(handler: (event: BodyEvent) => void): () => void {
    this.handlers.add(handler);
    return () => {
      this.handlers.delete(handler);
    };
  }

  async close(): Promise<void> {
    this.connected = false;
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
    this.handlers.clear();
  }

  private emit(event: BodyEvent): void {
    for (const handler of this.handlers) handler(event);
  }

  private tick(): void {
    const dt = 1 / this.hello.limits.telemetryHz;
    if (this.movingUntil > 0 && this.now() >= this.movingUntil) {
      this.speed = 0;
      this.turn = 0;
      this.movingUntil = 0;
    }

    this.x += this.speed * Math.cos(this.yaw) * dt;
    this.y += this.speed * Math.sin(this.yaw) * dt;
    this.yaw += this.turn * dt;

    const drain = 0.002 + Math.abs(this.speed) * 0.05;
    this.batteryPct = Math.max(0, this.batteryPct - drain * dt);

    if (!this.bumped && this.x >= this.wallM) {
      this.bumped = true;
      this.x = this.wallM;
      this.speed = 0;
      this.movingUntil = 0;
      this.emit({ type: 'event', kind: 'bump', detail: 'wall' });
    }

    this.emit({
      type: 'telemetry',
      batteryPct: Number(this.batteryPct.toFixed(2)),
      pose: { x: Number(this.x.toFixed(3)), y: Number(this.y.toFixed(3)), yaw: Number(this.yaw.toFixed(3)) },
      speed: Number(this.speed.toFixed(3)),
      tempC: 38,
      tiltDeg: 0,
    });

    this.emit({
      type: 'percept',
      obstacles: [{ angle: 0, distanceM: Number(Math.max(0, this.wallM - this.x).toFixed(2)) }],
    });
  }
}
