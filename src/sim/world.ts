/**
 * 轻量 2D 差速车世界：无依赖、确定性，供仿真网关和场景测试使用。
 * 不是物理引擎：只做运动学、碰撞、电量、简单射线感知。
 */
export interface SimObstacle {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SimWorldConfig {
  width: number;
  height: number;
  obstacles?: SimObstacle[];
  batteryPct?: number;
  telemetryHz?: number;
  maxSpeed?: number;
  maxTurn?: number;
  maxDurationMs?: number;
  /** 车身半径，用于碰撞与贴墙停止 */
  radiusM?: number;
}

export interface SimEvent {
  type: 'event';
  kind: 'bump' | 'pickup' | 'fall' | 'button' | 'wake';
  detail?: string;
}

export class SimWorld {
  readonly width: number;
  readonly height: number;
  readonly obstacles: SimObstacle[];
  readonly radiusM: number;
  readonly limits: { maxSpeed: number; maxTurn: number; maxDurationMs: number; telemetryHz: number };

  x = 0.3;
  y = 0.3;
  yaw = 0;
  speed = 0;
  turnRate = 0;
  batteryPct: number;
  private movingUntil = 0;
  private readonly events: SimEvent[] = [];
  private bumpLatched = false;

  constructor(config: SimWorldConfig) {
    this.width = config.width;
    this.height = config.height;
    this.obstacles = config.obstacles ?? [];
    this.radiusM = config.radiusM ?? 0.12;
    this.batteryPct = config.batteryPct ?? 100;
    this.limits = {
      maxSpeed: config.maxSpeed ?? 0.4,
      maxTurn: config.maxTurn ?? 1.2,
      maxDurationMs: config.maxDurationMs ?? 5_000,
      telemetryHz: config.telemetryHz ?? 10,
    };
  }

  now(nowMs = Date.now()): void {
    // 兼容旧调用：外部可以什么都不做
    this.movingUntil = nowMs;
  }

  command(command: { type: string; v?: number; w?: number; durationMs?: number }): { ok: boolean; why?: string } {
    if (command.type === 'stop') {
      this.speed = 0;
      this.turnRate = 0;
      return { ok: true };
    }
    if (command.type !== 'move') return { ok: true };
    if (this.batteryPct < 15) return { ok: false, why: 'low-battery' };
    const durationMs = Number(command.durationMs ?? 500);
    if (!Number.isFinite(durationMs) || durationMs <= 0 || durationMs > this.limits.maxDurationMs) {
      return { ok: false, why: 'duration-too-long' };
    }
    const v = Math.max(-this.limits.maxSpeed, Math.min(this.limits.maxSpeed, Number(command.v ?? 0)));
    const w = Math.max(-this.limits.maxTurn, Math.min(this.limits.maxTurn, Number(command.w ?? 0)));
    this.speed = v;
    this.turnRate = w;
    this.movingUntil = durationMs;
    return { ok: true };
  }

  /** 前进一小步；返回本步产生的事件。 */
  step(dtSeconds: number): SimEvent[] {
    if (this.movingUntil > 0) {
      this.movingUntil -= dtSeconds * 1_000;
      if (this.movingUntil <= 0) {
        this.movingUntil = 0;
        this.speed = 0;
        this.turnRate = 0;
      }
    }
    this.yaw += this.turnRate * dtSeconds;
    const nextX = this.x + this.speed * Math.cos(this.yaw) * dtSeconds;
    const nextY = this.y + this.speed * Math.sin(this.yaw) * dtSeconds;

    if (this.collides(nextX, nextY) || nextX < this.radiusM || nextX > this.width - this.radiusM || nextY < this.radiusM || nextY > this.height - this.radiusM) {
      this.speed = 0;
      this.turnRate = 0;
      this.movingUntil = 0;
      if (!this.bumpLatched) {
        this.bumpLatched = true;
        this.events.push({ type: 'event', kind: 'bump', detail: 'obstacle' });
      }
    } else {
      this.x = nextX;
      this.y = nextY;
      this.bumpLatched = false;
    }

    this.batteryPct = Math.max(0, this.batteryPct - (0.002 + Math.abs(this.speed) * 0.05) * dtSeconds);
    return this.drainEvents();
  }

  private collides(x: number, y: number): boolean {
    for (const obstacle of this.obstacles) {
      const nearestX = Math.max(obstacle.x, Math.min(x, obstacle.x + obstacle.w));
      const nearestY = Math.max(obstacle.y, Math.min(y, obstacle.y + obstacle.h));
      const dx = x - nearestX;
      const dy = y - nearestY;
      if (dx * dx + dy * dy < this.radiusM * this.radiusM) return true;
    }
    return false;
  }

  private drainEvents(): SimEvent[] {
    return this.events.splice(0, this.events.length);
  }

  /** 5 条射线（-60°/-30°/0°/30°/60°）的障碍距离，模拟 2D 雷达。 */
  percept(): { type: 'percept'; obstacles: Array<{ angle: number; distanceM: number }> } {
    const angles = [-Math.PI / 3, -Math.PI / 6, 0, Math.PI / 6, Math.PI / 3];
    const obstacles = angles.map((angle) => {
      const worldAngle = this.yaw + angle;
      return { angle, distanceM: Number(this.rayDistance(worldAngle).toFixed(2)) };
    });
    return { type: 'percept', obstacles };
  }

  private rayDistance(angle: number): number {
    const maxRange = 6;
    const step = 0.05;
    for (let d = step; d <= maxRange; d += step) {
      const x = this.x + Math.cos(angle) * d;
      const y = this.y + Math.sin(angle) * d;
      if (x < 0 || y < 0 || x > this.width || y > this.height) return d;
      if (this.collides(x, y)) return d;
    }
    return maxRange;
  }

  telemetry(): {
    type: 'telemetry';
    batteryPct: number;
    speed: number;
    pose: { x: number; y: number; yaw: number };
    tempC: number;
    tiltDeg: number;
  } {
    return {
      type: 'telemetry',
      batteryPct: Number(this.batteryPct.toFixed(2)),
      speed: Number(this.speed.toFixed(3)),
      pose: { x: Number(this.x.toFixed(3)), y: Number(this.y.toFixed(3)), yaw: Number(this.yaw.toFixed(3)) },
      tempC: 38,
      tiltDeg: 0,
    };
  }
}
