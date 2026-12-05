import type { AgentEvent } from '../app/event-store.js';
import type { LedgerSummary } from '../app/cost-ledger.js';
import type { Capability } from '../core/types.js';

export interface AggregatedEvents {
  summary: LedgerSummary;
  ignoredCount: number;
  opsCount: number;
  proactiveCount: number;
}

/** 纯函数：把 JSONL 事件聚合成周报要的数字。 */
export function aggregateEvents(events: readonly AgentEvent[]): AggregatedEvents {
  const byCapability: Record<Capability, number> = { L0: 0, L1: 0, L2: 0, L3: 0 };
  let turns = 0;
  let costCny = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  let ignoredCount = 0;
  let opsCount = 0;
  let proactiveCount = 0;

  for (const event of events) {
    if (event.type === 'turn') {
      turns += 1;
      costCny += event.costCny ?? 0;
      promptTokens += event.promptTokens ?? 0;
      completionTokens += event.completionTokens ?? 0;
      const capability = event.capability;
      if (capability === 'L0' || capability === 'L1' || capability === 'L2' || capability === 'L3') {
        byCapability[capability] += 1;
      }
    } else if (event.type === 'ignore') {
      ignoredCount += 1;
    } else if (event.type === 'ops') {
      opsCount += 1;
    } else if (event.type === 'proactive') {
      proactiveCount += 1;
    }
  }

  return {
    summary: { turns, costCny, promptTokens, completionTokens, byCapability },
    ignoredCount,
    opsCount,
    proactiveCount,
  };
}
