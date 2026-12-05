import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aggregateEvents } from '../src/reports/aggregate.js';
import type { AgentEvent } from '../src/app/event-store.js';

function event(partial: Partial<AgentEvent> & Pick<AgentEvent, 'type' | 'at'>): AgentEvent {
  return { v: 1, chatId: 'c', ...partial };
}

test('聚合 turn / ignore / ops', () => {
  const result = aggregateEvents([
    event({ type: 'turn', at: '2026-12-01T00:00:00Z', capability: 'L2', costCny: 0.01, promptTokens: 10, completionTokens: 5 }),
    event({ type: 'turn', at: '2026-12-01T00:01:00Z', capability: 'L3', costCny: 0.02, promptTokens: 20, completionTokens: 8 }),
    event({ type: 'ignore', at: '2026-12-01T00:02:00Z', reason: 'group-silent' }),
    event({ type: 'ignore', at: '2026-12-01T00:03:00Z', reason: 'peak-mention-only' }),
    event({ type: 'ops', at: '2026-12-01T00:04:00Z' }),
    event({ type: 'proactive', at: '2026-12-01T00:05:00Z' }),
  ]);

  assert.equal(result.summary.turns, 2);
  assert.equal(result.summary.costCny.toFixed(3), '0.030');
  assert.equal(result.summary.byCapability.L2, 1);
  assert.equal(result.summary.byCapability.L3, 1);
  assert.equal(result.ignoredCount, 2);
  assert.equal(result.opsCount, 1);
  assert.equal(result.proactiveCount, 1);
});
