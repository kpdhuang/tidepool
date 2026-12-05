/**
 * 治理内核：把「允许 / 拒绝 / 延迟」抽成一套与场景无关的三态裁决。
 *
 * 关键设计：
 *   - 延迟（defer）只在 deferrable 模式存在；realtime 模式下会被降级成拒绝。
 *     社交里的「等 5 分钟再发」是有意义的，物理里的「等 3 秒再前进」可能是事故。
 *   - 硬例外（hardException）由调用方声明（例如 stop），内核不写死任何一种动作。
 *     它只承诺：在这套裁决里，「例外」是一个显式参数，而不是藏在判断链最前面的 if。
 */
export type TimeMode = 'deferrable' | 'realtime';
export type Origin = 'owner' | 'admin' | 'agent' | 'teleop' | 'system';

export interface GovernanceRequest {
  timeMode: TimeMode;
  origin: Origin;
  /** 调用方声明「这次动作不可被拒绝」（如急停）；内核只负责表达，不负责判断该不该 */
  hardException?: boolean;
}

export type GovernanceVerdict =
  | { outcome: 'allow'; hard?: boolean }
  | { outcome: 'deny'; reason: string }
  | { outcome: 'defer'; waitMs: number; reason: string };

export function allow(hard = false): GovernanceVerdict {
  return hard ? { outcome: 'allow', hard: true } : { outcome: 'allow' };
}

export function deny(reason: string): GovernanceVerdict {
  return { outcome: 'deny', reason };
}

export function defer(waitMs: number, reason: string): GovernanceVerdict {
  return { outcome: 'defer', waitMs, reason };
}

/**
 * 把策略裁决落到具体时间模式上：
 *   - realtime 不允许 defer（等待在物理上是风险）→ 降级成 deny('no-wait-realtime')
 *   - hardException 优先级最高：除 allow 外一律改写成 allow(hard)
 */
export function enforceTimeMode(verdict: GovernanceVerdict, request: GovernanceRequest): GovernanceVerdict {
  if (request.hardException === true) return allow(true);
  if (request.timeMode === 'realtime' && verdict.outcome === 'defer') return deny('no-wait-realtime');
  return verdict;
}

export function isAllowed(verdict: GovernanceVerdict): boolean {
  return verdict.outcome === 'allow';
}
