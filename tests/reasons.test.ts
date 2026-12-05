import assert from 'node:assert/strict';
import { test } from 'node:test';
import { REASON_CODES, isReasonCode } from '../src/core/reasons.js';
import { explainReason } from '../src/app/decision-text.js';

test('每个原因码都有中文标签和人话解释', () => {
  assert.ok(REASON_CODES.length > 40);
  assert.equal(new Set(REASON_CODES).size, REASON_CODES.length);
  for (const code of REASON_CODES) {
    const text = explainReason(code);
    assert.ok(text.label.length > 0, `${code} 缺标签`);
    assert.ok(text.why.length > 0, `${code} 缺解释`);
    assert.notEqual(text.label, code, `${code} 标签不应回退成英文码`);
  }
});

test('未知原因码不崩，回退成原码', () => {
  assert.equal(isReasonCode('not-a-real-code'), false);
  assert.deepEqual(explainReason('not-a-real-code'), { label: 'not-a-real-code', why: '' });
});
