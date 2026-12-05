/**
 * 在线状态跟随作息：
 *   睡着的时段 → 隐身（对方看是离线，但消息照收）
 *   上班时段   → 离开（在电脑前但不是随时看）
 *   其余时间   → 在线
 *
 * 为什么不随机闪：腾讯看的是「行为分布」，一天里状态乱跳比一直在线更像机器。
 * 所以这里只有四个切换点（起床 / 上班 / 下班 / 睡觉），而且带防抖。
 */
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { ClockPort } from '../ports/clock.js';
import { periodAt, type ScheduleConfig } from './schedule.js';

export interface PresenceConfig {
  enabled: boolean;
  /** 11 我在线上 */
  online: number;
  /** 31 离开 */
  away: number;
  /** 41 隐身 */
  invisible: number;
  /** 两次切换最小间隔，防止状态抖动 */
  minChangeGapMinutes: number;
}

export const DEFAULT_PRESENCE: PresenceConfig = {
  enabled: true,
  online: 11,
  away: 31,
  invisible: 41,
  minChangeGapMinutes: 10,
};

/** 上班时段：人在，但不看手机。 */
const AWAY_PERIODS = new Set(['work_am', 'work_pm']);

/**
 * 风控暂停期间不要动任何账号状态。
 * 标记文件 6 小时内有效，和面板的判断保持一致。
 */
export async function riskPaused(dir: string, now: Date, freshMs = 6 * 3_600_000): Promise<boolean> {
  for (const name of ['qq-flapping', 'qq-risk-controlled']) {
    try {
      const info = await stat(join(dir, name));
      if (now.getTime() - info.mtimeMs < freshMs) return true;
    } catch {
      // 文件不存在就是没暂停
    }
  }
  return false;
}

export interface PresenceOptions {
  clock: ClockPort;
  schedule: ScheduleConfig;
  config: PresenceConfig;
  /** 风控暂停：返回 true 时这一轮什么都不做 */
  paused: (now: Date) => Promise<boolean>;
  /** 实际下发；失败要抛错，这样不会把失败当成已生效 */
  apply: (status: number) => Promise<void>;
  log?: (line: string) => void;
}

export class Presence {
  private lastApplied: number | undefined;
  private lastChangeAt = 0;
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly options: PresenceOptions) {}

  /** 现在应该是什么状态。纯函数，方便单测。 */
  target(now: Date = this.options.clock.now()): number {
    const period = periodAt(now, this.options.schedule);
    if (period === null) return this.options.config.invisible;
    if (AWAY_PERIODS.has(period.name)) return this.options.config.away;
    return this.options.config.online;
  }

  /**
   * 比对并下发。返回真正切换成的状态；没变更 / 被防抖 / 风控暂停时返回 undefined。
   */
  async sync(): Promise<number | undefined> {
    if (!this.options.config.enabled) return undefined;
    const now = this.options.clock.now();
    const target = this.target(now);
    if (target === this.lastApplied) return undefined;

    const gapMs = this.options.config.minChangeGapMinutes * 60_000;
    if (this.lastApplied !== undefined && now.getTime() - this.lastChangeAt < gapMs) {
      return undefined;
    }
    if (await this.options.paused(now)) {
      this.options.log?.('presence: 风控暂停中，不切换在线状态');
      return undefined;
    }

    try {
      await this.options.apply(target);
    } catch (error) {
      this.options.log?.(
        `presence: 切换失败 ${error instanceof Error ? error.message : String(error)}（下次再试）`,
      );
      return undefined;
    }

    this.lastApplied = target;
    this.lastChangeAt = now.getTime();
    this.options.log?.(`presence: 状态切到 ${target}`);
    return target;
  }

  start(intervalMs = 60_000): void {
    if (this.timer !== undefined) return;
    void this.sync();
    this.timer = setInterval(() => {
      void this.sync();
    }, intervalMs);
    this.timer.unref();
  }

  async stop(): Promise<void> {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
  }
}
