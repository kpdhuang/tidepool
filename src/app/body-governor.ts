import type { BodyCommand, BodyHello } from '../ports/body.js';
import { allow, deny, enforceTimeMode, type GovernanceVerdict } from '../core/governance.js';
import { SlidingWindow } from '../core/rate-window.js';
import { inQuietHours } from '../core/quiet-hours.js';

/** 动作治理：身体侧是 realtime —— 不允许「等一会儿再动」。 */
export interface BodyGovernorConfig {
  /** 主机侧硬上限，低于身体自身限制 */
  maxDurationMs: number;
  hourlyLimit: number;
  dailyLimit: number;
  minBatteryPct: number;
  /** 静默时段只挡 agent 自主动作，主人手动操作不受限 */
  quietHours: { from: string; to: string };
  /** agent 的移动命令必须显式确认 */
  agentNeedsConfirm: boolean;
}

export const DEFAULT_BODY_GOVERNOR: BodyGovernorConfig = {
  maxDurationMs: 5_000,
  hourlyLimit: 10,
  dailyLimit: 50,
  minBatteryPct: 20,
  quietHours: { from: '23:30', to: '07:30' },
  agentNeedsConfirm: true,
};

export interface GateContext {
  hello: BodyHello;
  batteryPct?: number;
  source: 'owner' | 'agent' | 'teleop';
  confirmed?: boolean;
  nowMs?: number;
}

export type BodyGateResult =
  | { ok: true; command: BodyCommand }
  | { ok: false; reason: string };

export class BodyGovernor {
  private readonly hourly = new SlidingWindow(3_600_000);
  private readonly daily = new SlidingWindow(86_400_000);
  private leaseUntil = 0;

  constructor(
    readonly config: BodyGovernorConfig = DEFAULT_BODY_GOVERNOR,
    private readonly now: () => number = Date.now,
  ) {}

  grantTeleop(ms = 10_000): number {
    this.leaseUntil = Math.max(this.leaseUntil, this.now() + ms);
    return this.leaseUntil;
  }

  leaseActive(nowMs = this.now()): boolean {
    return this.leaseUntil > nowMs;
  }

  stats(): { lastHour: number; lastDay: number } {
    const now = this.now();
    return { lastHour: this.hourly.count(now), lastDay: this.daily.count(now) };
  }

  /** 内核裁决版：允许 / 拒绝；realtime 下没有 defer。 */
  evaluate(command: BodyCommand, context: GateContext): GovernanceVerdict {
    const nowMs = context.nowMs ?? this.now();
    return enforceTimeMode(this.decide(command, context, nowMs), {
      timeMode: 'realtime',
      origin: context.source === 'owner' ? 'owner' : context.source === 'agent' ? 'agent' : 'system',
      // stop/急停是硬例外：内核只按调用方声明处理，不在这里写死业务
      hardException: command.type === 'stop',
    });
  }

  private decide(command: BodyCommand, context: GateContext, nowMs: number): GovernanceVerdict {
    if (this.leaseActive(nowMs) && context.source === 'agent') return deny('teleop-lease');
    if (context.source === 'agent' && this.config.agentNeedsConfirm && context.confirmed !== true) {
      return deny('needs-confirmation');
    }
    if (context.batteryPct !== undefined && context.batteryPct < this.config.minBatteryPct) {
      return deny('battery-low');
    }
    if (context.source === 'agent' && inQuietHours(nowMs, this.config.quietHours)) return deny('quiet-hours');
    if (this.hourly.count(nowMs) >= this.config.hourlyLimit) return deny('hourly-limit');
    if (this.daily.count(nowMs) >= this.config.dailyLimit) return deny('daily-limit');
    if (this.clamp(command, context.hello) === null) return deny('bad-params');
    return allow();
  }

  gate(command: BodyCommand, context: GateContext): BodyGateResult {
    const nowMs = context.nowMs ?? this.now();
    const verdict = this.evaluate(command, context);
    if (verdict.outcome !== 'allow') {
      return { ok: false, reason: verdict.outcome === 'deny' ? verdict.reason : 'no-wait-realtime' };
    }
    if (command.type === 'stop') return { ok: true, command };
    const clamped = this.clamp(command, context.hello);
    if (clamped === null) return { ok: false, reason: 'bad-params' };
    this.hourly.record(nowMs);
    this.daily.record(nowMs);
    return { ok: true, command: clamped };
  }

  private clamp(command: BodyCommand, hello: BodyHello): BodyCommand | null {
    if (command.type !== 'move') return command;
    const durationMs = Math.min(command.durationMs, hello.limits.maxDurationMs, this.config.maxDurationMs);
    if (!Number.isFinite(durationMs) || durationMs <= 0) return null;
    const v = Math.max(-hello.limits.maxSpeed, Math.min(hello.limits.maxSpeed, command.v));
    const w = Math.max(-hello.limits.maxTurn, Math.min(hello.limits.maxTurn, command.w));
    return { ...command, v, w, durationMs: Math.round(durationMs) };
  }
}
