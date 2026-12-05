import type { BodyCommand, BodyHello } from '../ports/body.js';

/** 动作治理：仿 send-governor，先判断再下发；stop 永远放行。 */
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

function minutesOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

function inQuiet(nowMs: number, quiet: { from: string; to: string }): boolean {
  // 固定按北京时间判断，避免 CI/UTC 机器上静默时段错位
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(nowMs));
  const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? '0');
  const minute = Number(parts.find((part) => part.type === 'minute')?.value ?? '0');
  const minutes = hour * 60 + minute;
  const from = minutesOf(quiet.from);
  const to = minutesOf(quiet.to);
  if (from === to) return false;
  return from < to ? minutes >= from && minutes < to : minutes >= from || minutes < to;
}

export class BodyGovernor {
  private readonly stamps: number[] = [];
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
    return {
      lastHour: this.stamps.filter((at) => now - at < 3_600_000).length,
      lastDay: this.stamps.filter((at) => now - at < 86_400_000).length,
    };
  }

  gate(command: BodyCommand, context: GateContext): BodyGateResult {
    const nowMs = context.nowMs ?? this.now();
    // 停止/急停永远放行，哪怕电量低、静默时段、别人在遥控
    if (command.type === 'stop') return { ok: true, command };

    if (this.leaseActive(nowMs) && context.source === 'agent') {
      return { ok: false, reason: 'teleop-lease' };
    }
    if (context.source === 'agent' && this.config.agentNeedsConfirm && context.confirmed !== true) {
      return { ok: false, reason: 'needs-confirmation' };
    }
    if (context.batteryPct !== undefined && context.batteryPct < this.config.minBatteryPct) {
      return { ok: false, reason: 'battery-low' };
    }
    if (context.source === 'agent' && inQuiet(nowMs, this.config.quietHours)) {
      return { ok: false, reason: 'quiet-hours' };
    }
    const { lastHour, lastDay } = this.stats();
    if (lastHour >= this.config.hourlyLimit) return { ok: false, reason: 'hourly-limit' };
    if (lastDay >= this.config.dailyLimit) return { ok: false, reason: 'daily-limit' };

    const command2 = this.clamp(command, context.hello);
    if (command2 === null) return { ok: false, reason: 'bad-params' };
    this.stamps.push(nowMs);
    return { ok: true, command: command2 };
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
