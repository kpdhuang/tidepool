import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildStyleHint, endsWithQuestion, isShortFollowUp } from '../src/app/reply-shape.js';

test('问句判断', () => {
  assert.equal(endsWithQuestion('你吃了吗？'), true);
  assert.equal(endsWithQuestion('为啥'), false);
  assert.equal(endsWithQuestion('在'), false);
});

test('短接话判断', () => {
  assert.equal(isShortFollowUp('嗯'), true);
  assert.equal(isShortFollowUp('好'), true);
  assert.equal(isShortFollowUp('我在想今天要吃什么'), false);
});

test('连续两轮问句时提示别再问', () => {
  const hint = buildStyleHint({ recentSelf: ['你吃了吗？', '要点啥？'], lastUser: '都行', hasHistory: true });
  assert.ok(hint?.includes('不要再问'));
  assert.ok(hint?.includes('不要开新话题'));
});

test('没有连续问句时不给多余的「别问」约束', () => {
  const hint = buildStyleHint({ recentSelf: ['好', '行'], lastUser: '随便', hasHistory: true });
  assert.ok(hint === undefined || !hint.includes('不要再问'));
});
