import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SCENARIOS } from '../src/eval/scenarios.js';
import { runScenario } from '../src/eval/runner.js';

test('合成场景全部符合预期决策', async () => {
  for (const scenario of SCENARIOS) {
    const result = await runScenario(scenario);
    const failed = result.steps.filter((step) => !step.ok);
    assert.deepEqual(
      failed.map((step) => `${step.message.id}: ${step.detail ?? ''}`),
      [],
      `${scenario.id} 未通过`,
    );
    assert.equal(result.metrics.total, scenario.messages.length);
  }
});

test('评测是确定性的：同一场景跑两次结果一致', async () => {
  const scenario = SCENARIOS.find((item) => item.id === 'humanize-miss');
  assert.ok(scenario !== undefined);
  const first = await runScenario(scenario);
  const second = await runScenario(scenario);
  assert.deepEqual(
    first.steps.map((step) => [step.outcome, step.reason]),
    second.steps.map((step) => [step.outcome, step.reason]),
  );
});

test('指标能抓出误沉默', async () => {
  const result = await runScenario({
    id: 'wrong-expectation',
    name: '故意写错预期',
    description: '用于验证指标',
    messages: [
      {
        id: 'w1',
        at: '2026-12-01T02:00:00.000Z',
        chatType: 'group',
        chatId: '1000000003',
        senderId: '1000000004',
        text: '随便聊聊',
        expected: 'speak',
      },
    ],
  });
  assert.equal(result.passed, false);
  assert.equal(result.metrics.falseSilence, 1);
});

test('基线比较：正确数下降/误回增加算回归，改善不算', async () => {
  const { compareBaseline, toBaseline } = await import('../src/eval/baseline.js');
  const baseResult = {
    id: 'x',
    name: 'x',
    passed: true,
    steps: [],
    metrics: { total: 3, matched: 3, falseReply: 0, falseSilence: 0, lowConfidenceSilence: 0 },
  };
  const baseline = toBaseline([baseResult]);

  const worse = compareBaseline(baseline, [
    { ...baseResult, metrics: { ...baseResult.metrics, matched: 2, falseReply: 1 } },
  ]);
  assert.equal(worse.ok, false);
  assert.ok(worse.regressions.some((item) => item.field === 'matched'));
  assert.ok(worse.regressions.some((item) => item.field === 'falseReply'));

  const better = compareBaseline(baseline, [
    { ...baseResult, metrics: { ...baseResult.metrics, matched: 3 } },
  ]);
  assert.equal(better.ok, true);
  assert.deepEqual(better.regressions, []);
});

test('场景数量与 ID 唯一', () => {
  assert.equal(SCENARIOS.length, 18);
  assert.equal(new Set(SCENARIOS.map((item) => item.id)).size, SCENARIOS.length);
});
