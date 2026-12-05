import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CostLedger } from '../src/app/cost-ledger.js';
import { buildWeeklyReport, isoWeek } from '../src/reports/weekly.js';
import type { MachineProfile } from '../src/system/profile.js';
import type { Turn } from '../src/core/types.js';

const machine: MachineProfile = {
  tier: 'A',
  cpuCores: 8,
  memTotalGiB: 5.7,
  diskFreeGiB: 200,
  hasDiscreteGpu: false,
  gpuVendors: [],
  assumptions: { averageWatts: 12, cnyPerKwh: 0.65, apiBudgetCnyPerYear: 120 },
  estimate: { kwhPerYear: 105.1, powerCostCnyPerYear: 68, totalCostCnyPerYear: 188 },
};

const summary = {
  turns: 3,
  costCny: 0.0123,
  promptTokens: 100,
  completionTokens: 50,
  byCapability: { L0: 1, L1: 0, L2: 2, L3: 0 } as const,
};

test('周报包含关键数字与沉默率', () => {
  const md = buildWeeklyReport({
    generatedAt: new Date('2026-12-01T00:00:00.000Z'),
    periodStart: new Date('2026-11-24T00:00:00.000Z'),
    periodEnd: new Date('2026-12-01T00:00:00.000Z'),
    summary,
    ignoredCount: 9,
    machine,
    notes: ['测试备注'],
    suggestions: ['下周建议'],
  });
  assert.ok(md.includes('潮池周报'));
  assert.ok(md.includes('推理轮次 | 3'));
  assert.ok(md.includes('沉默率 | 75.0%'));
  assert.ok(md.includes('0.0123'));
  assert.ok(md.includes('档位：A'));
  assert.ok(md.includes('测试备注'));
  assert.ok(md.includes('下周建议'));
});

test('ISO 周计算', () => {
  assert.equal(isoWeek(new Date('2026-01-01T00:00:00.000Z')), 1);
  assert.equal(isoWeek(new Date('2025-12-29T00:00:00.000Z')), 1);
});

test('账本快照可往返', () => {
  const turn: Turn = {
    v: 1,
    id: 't1',
    input: {
      v: 1,
      id: 'm',
      channel: 'mock',
      chatType: 'private',
      chatId: 'c',
      senderId: '1',
      text: 'x',
      mentions: [],
      at: '2026-12-01T00:00:00.000Z',
    },
    capability: 'L2',
    output: 'y',
    usage: { promptTokens: 10, completionTokens: 5, costCny: 0.001 },
    startedAt: '2026-12-01T00:00:00.000Z',
    endedAt: '2026-12-01T00:00:00.000Z',
  };
  const ledger = new CostLedger();
  ledger.record(turn);
  const restored = CostLedger.fromSnapshot(ledger.snapshot());
  assert.equal(restored.summary().turns, 1);
  assert.equal(restored.totalCostCny().toFixed(4), '0.0010');
});

test('非法快照会抛错', () => {
  assert.throws(() => CostLedger.fromSnapshot({ v: 2, turns: [] } as never), /格式非法/);
});
