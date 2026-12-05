import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decide, explainDecision, fromRoute, summarizeSilences, isSilence } from '../src/app/decision.js';

test('decide：置信度被限制在 0–1，动作与来源保留', () => {
  const decision = decide({ action: 'ignore', reason: 'missed', source: 'humanize', chatId: 'c', confidence: 2 });
  assert.equal(decision.confidence, 1);
  assert.equal(decision.action, 'ignore');
  assert.equal(decision.source, 'humanize');
  assert.ok(!Number.isNaN(Date.parse(decision.at)));
});

test('fromRoute：model → speak，ignore → 沉默，带策略来源', () => {
  const reply = fromRoute({ action: 'model', budgetTokens: 100, reason: 'owner-chat' }, { chatId: 'p', capability: 'L2' });
  assert.equal(reply.action, 'speak');
  assert.equal(reply.source, 'policy');
  assert.equal(reply.confidence, 0.85);

  const silent = fromRoute({ action: 'ignore', budgetTokens: 0, reason: 'casual-miss' }, { chatId: 'g' });
  assert.equal(silent.action, 'ignore');
  assert.equal(silent.confidence, 0.5);
  assert.equal(isSilence(silent), true);
});

test('explainDecision：中文标签 + 来源 + 把握', () => {
  const decision = decide({ action: 'ignore', reason: 'quiet-hours', source: 'schedule', chatId: 'c', confidence: 0.95 });
  const explanation = explainDecision(decision);
  assert.equal(explanation.label, '静默时段');
  assert.match(explanation.line, /作息/);
  assert.match(explanation.line, /95%/);
  assert.ok(explanation.why.length > 0);
});

test('summarizeSilences：按原因和来源聚合，只算沉默', () => {
  const summary = summarizeSilences([
    decide({ action: 'ignore', reason: 'missed', source: 'humanize', chatId: 'a' }),
    decide({ action: 'ignore', reason: 'missed', source: 'humanize', chatId: 'b' }),
    decide({ action: 'ignore', reason: 'quiet-hours', source: 'schedule', chatId: 'c' }),
    decide({ action: 'speak', reason: 'owner-chat', source: 'policy', chatId: 'd' }),
  ]);
  assert.equal(summary.total, 3);
  assert.deepEqual(summary.byReason[0], { reason: 'missed', label: '故意漏回', count: 2 });
  assert.deepEqual(summary.bySource[0], { source: 'humanize', count: 2 });
});
