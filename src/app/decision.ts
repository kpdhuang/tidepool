/**
 * 判断对象的 app 层工具：中文解释、聚合、低把握标记。
 * 类型与工厂在 src/policy/decision.ts（策略引擎直接返回它）。
 */
export type {
  Decision,
  DecisionAction,
  DecisionInput,
  DecisionSource,
} from '../policy/decision.js';
export { decide, fromRoute, confidenceFor } from '../policy/decision.js';

import { explainReason } from './decision-text.js';
import type { Decision, DecisionSource } from '../policy/decision.js';

export const SOURCE_LABEL: Record<DecisionSource, string> = {
  policy: '策略',
  humanize: '拟人',
  schedule: '作息',
  safety: '边界',
  governor: '风控',
  command: '指令',
};

export function sourceLabel(source: string | undefined): string | undefined {
  if (source === undefined) return undefined;
  return SOURCE_LABEL[source as DecisionSource];
}

export function isSilence(decision: Decision): boolean {
  return decision.action === 'ignore' || decision.action === 'defer' || decision.action === 'leave';
}

export interface DecisionExplanation {
  label: string;
  why: string;
  /** 一行给 !why 用：原因 · 来源 · 置信度 */
  line: string;
}

export function explainDecision(decision: Decision): DecisionExplanation {
  const reason = explainReason(decision.reason);
  const parts = [reason.label];
  const source = SOURCE_LABEL[decision.source];
  if (source !== undefined) parts.push(source);
  parts.push(`把握 ${Math.round(decision.confidence * 100)}%`);
  if (decision.confidence < 0.6) parts.push('低把握');
  return { label: reason.label, why: reason.why, line: parts.join(' · ') };
}

/** 统计沉默原因/来源，供 !why 和仪表盘用。 */
export function summarizeSilences(
  decisions: readonly Decision[],
): { total: number; byReason: Array<{ reason: string; label: string; count: number }>; bySource: Array<{ source: DecisionSource; count: number }> } {
  const reasons = new Map<string, number>();
  const sources = new Map<DecisionSource, number>();
  for (const decision of decisions) {
    if (!isSilence(decision)) continue;
    reasons.set(decision.reason, (reasons.get(decision.reason) ?? 0) + 1);
    sources.set(decision.source, (sources.get(decision.source) ?? 0) + 1);
  }
  return {
    total: [...reasons.values()].reduce((sum, count) => sum + count, 0),
    byReason: [...reasons.entries()]
      .map(([reason, count]) => ({ reason, label: explainReason(reason).label, count }))
      .sort((a, b) => b.count - a.count),
    bySource: [...sources.entries()].map(([source, count]) => ({ source, count })).sort((a, b) => b.count - a.count),
  };
}
