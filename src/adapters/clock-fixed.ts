import type { ClockPort } from '../ports/clock.js';

/** 固定时钟：让测试与回放可重复。 */
export class FixedClock implements ClockPort {
  constructor(private current: Date) {}

  now(): Date {
    return new Date(this.current.getTime());
  }

  advance(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}
