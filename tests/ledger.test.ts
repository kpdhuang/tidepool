import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Capability, Turn } from '../src/core/types.js';
import { CostLedger } from '../src/app/cost-ledger.js';

function turn(id: string, endedAt: string, costCny: number, capability: Capability = 'L2'): Turn {
  return {
    v: 1,
    id,
    input: {
      v: 1,
      id: 'm',
      channel: 'mock',
      chatType: 'private',
      chatId: 'c',
      senderId: '1',
      text: 'x',
      mentions: [],
      at: endedAt,
    },
    capability,
    output: 'y',
    usage: { promptTokens: 10, completionTokens: 5, costCny },
    startedAt: endedAt,
    endedAt,
  };
}

test('累计总花费', () => {
  const ledger = new CostLedger();
  ledger.record(turn('t1', '2026-12-01T00:00:00.000Z', 0.01));
  ledger.record(turn('t2', '2026-12-01T01:00:00.000Z', 0.02));
  assert.equal(ledger.totalCostCny().toFixed(3), '0.030');
});

test('按天过滤花费', () => {
  const ledger = new CostLedger();
  ledger.record(turn('t1', '2026-12-01T00:00:00.000Z', 0.01));
  ledger.record(turn('t2', '2026-12-02T00:00:00.000Z', 0.05));
  assert.equal(ledger.spentOn(new Date('2026-12-01T12:00:00.000Z')).toFixed(3), '0.010');
  assert.equal(ledger.spentOn(new Date('2026-12-02T00:00:00.000Z')).toFixed(3), '0.050');
});

test('汇总包含能力分布与 token', () => {
  const ledger = new CostLedger();
  ledger.record(turn('t1', '2026-12-01T00:00:00.000Z', 0.01, 'L2'));
  ledger.record(turn('t2', '2026-12-01T00:00:00.000Z', 0.02, 'L3'));
  const summary = ledger.summary();
  assert.equal(summary.turns, 2);
  assert.equal(summary.byCapability.L2, 1);
  assert.equal(summary.byCapability.L3, 1);
  assert.equal(summary.promptTokens, 20);
  assert.equal(summary.completionTokens, 10);
});


test('seedSpent 会把重启前当天成本算进预算', () => {
  const ledger = new CostLedger();
  ledger.seedSpent(new Date('2026-12-01T04:00:00.000Z'), 0.42);
  assert.equal(ledger.spentOn(new Date('2026-12-01T05:00:00.000Z')), 0.42);
});
