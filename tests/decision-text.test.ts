import assert from 'node:assert/strict';
import { test } from 'node:test';
import { explainActivity, explainReason } from '../src/app/decision-text.js';

test('已知原因有中文标签和解释', () => {
  assert.equal(explainReason('peak-mention-only').label, '峰价只回被叫');
  assert.ok(explainReason('casual-miss').why.includes('掷'));
  assert.equal(explainReason('owner-followup').label, '接着刚才说');
});

test('未知原因原样显示，不崩', () => {
  assert.equal(explainReason('something-new').label, 'something-new');
  assert.equal(explainReason(undefined).label, '未知');
});

test('峰谷语境有说明', () => {
  assert.equal(explainActivity('peak'), '峰价 ×1.0');
  assert.equal(explainActivity('offpeak'), '谷价 ×0.5');
  assert.equal(explainActivity(undefined), '');
});
