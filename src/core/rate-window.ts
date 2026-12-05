/** 纯数组窗口计数：给持久化状态（JSON 里存的是时间戳数组）复用。 */
export function countInWindow(stamps: readonly number[], nowMs: number, windowMs: number): number {
  const cutoff = nowMs - windowMs;
  let count = 0;
  for (const at of stamps) if (at > cutoff) count += 1;
  return count;
}

/** 滑动窗口计数：限流窗口的公共实现，治理层不再各写一份数组过滤。 */
export class SlidingWindow {
  private readonly stamps: number[] = [];

  constructor(readonly windowMs: number) {}

  record(nowMs: number): void {
    this.stamps.push(nowMs);
    this.prune(nowMs);
  }

  count(nowMs: number): number {
    this.prune(nowMs);
    return this.stamps.length;
  }

  private prune(nowMs: number): void {
    const cutoff = nowMs - this.windowMs;
    let drop = 0;
    while (drop < this.stamps.length && (this.stamps[drop] ?? Infinity) <= cutoff) drop += 1;
    if (drop > 0) this.stamps.splice(0, drop);
  }
}
