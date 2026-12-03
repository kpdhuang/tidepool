export interface DecayOptions {
  /** 权重减半所需天数 */
  halfLifeDays: number;
  /** 权重下限，避免归零后完全不可检索 */
  floor: number;
}

export const DEFAULT_DECAY: DecayOptions = { halfLifeDays: 30, floor: 0.05 };

/** 指数衰减：weight * 0.5^(daysSinceUpdate / halfLife)。 */
export function decayWeight(
  weight: number,
  updatedAt: string,
  now: Date,
  options: DecayOptions = DEFAULT_DECAY,
): number {
  const updated = Date.parse(updatedAt);
  if (Number.isNaN(updated)) return weight;
  const days = Math.max(0, (now.getTime() - updated) / 86_400_000);
  const decayed = weight * 0.5 ** (days / Math.max(1, options.halfLifeDays));
  return Math.max(options.floor, Number(decayed.toFixed(3)));
}
