/**
 * 评测基线：记录当前场景指标；之后每次跑 eval 与它比较，防止「改策略把判断改坏」。
 */
import type { ScenarioResult } from './runner.js';

export interface BaselineEntry {
  id: string;
  total: number;
  matched: number;
  falseReply: number;
  falseSilence: number;
}

export interface Baseline {
  v: 1;
  generatedAt: string;
  totals: { steps: number; matched: number; falseReply: number; falseSilence: number; lowConfidenceSilence: number };
  scenarios: BaselineEntry[];
}

export function toBaseline(results: readonly ScenarioResult[]): Baseline {
  return {
    v: 1,
    generatedAt: new Date().toISOString(),
    totals: {
      steps: results.reduce((sum, item) => sum + item.metrics.total, 0),
      matched: results.reduce((sum, item) => sum + item.metrics.matched, 0),
      falseReply: results.reduce((sum, item) => sum + item.metrics.falseReply, 0),
      falseSilence: results.reduce((sum, item) => sum + item.metrics.falseSilence, 0),
      lowConfidenceSilence: results.reduce((sum, item) => sum + item.metrics.lowConfidenceSilence, 0),
    },
    scenarios: results.map((item) => ({
      id: item.id,
      total: item.metrics.total,
      matched: item.metrics.matched,
      falseReply: item.metrics.falseReply,
      falseSilence: item.metrics.falseSilence,
    })),
  };
}

export interface Regression {
  id: string;
  field: string;
  before: number;
  after: number;
}

export interface BaselineComparison {
  regressions: Regression[];
  improvements: Regression[];
  ok: boolean;
}

/** 恶化才算回归：正确数变少、误回/误沉默变多。 */
export function compareBaseline(baseline: Baseline, results: readonly ScenarioResult[]): BaselineComparison {
  const byId = new Map(baseline.scenarios.map((entry) => [entry.id, entry]));
  const regressions: Regression[] = [];
  const improvements: Regression[] = [];

  for (const result of results) {
    const before = byId.get(result.id);
    if (before === undefined) continue; // 新场景没有基线，不拦
    const after = {
      total: result.metrics.total,
      matched: result.metrics.matched,
      falseReply: result.metrics.falseReply,
      falseSilence: result.metrics.falseSilence,
    };
    const worse: Array<[keyof typeof after, 'down' | 'up']> = [
      ['matched', 'down'],
      ['falseReply', 'up'],
      ['falseSilence', 'up'],
    ];
    for (const [field, direction] of worse) {
      const delta = after[field] - before[field];
      if (direction === 'down' ? delta < 0 : delta > 0) {
        regressions.push({ id: result.id, field, before: before[field], after: after[field] });
      } else if (direction === 'down' ? delta > 0 : delta < 0) {
        improvements.push({ id: result.id, field, before: before[field], after: after[field] });
      }
    }
  }

  const beforeTotal = baseline.totals;
  const afterTotal = {
    matched: results.reduce((sum, item) => sum + item.metrics.matched, 0),
    falseReply: results.reduce((sum, item) => sum + item.metrics.falseReply, 0),
    falseSilence: results.reduce((sum, item) => sum + item.metrics.falseSilence, 0),
  };
  if (afterTotal.matched < beforeTotal.matched) regressions.push({ id: '总计', field: 'matched', before: beforeTotal.matched, after: afterTotal.matched });
  if (afterTotal.falseReply > beforeTotal.falseReply) regressions.push({ id: '总计', field: 'falseReply', before: beforeTotal.falseReply, after: afterTotal.falseReply });
  if (afterTotal.falseSilence > beforeTotal.falseSilence) regressions.push({ id: '总计', field: 'falseSilence', before: beforeTotal.falseSilence, after: afterTotal.falseSilence });

  return { regressions, improvements, ok: regressions.length === 0 };
}
