import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildStyleHint, endsWithQuestion, isShortFollowUp, looksLikeTaskWork } from '../src/app/reply-shape.js';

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

test('助手任务判断：技术问题/任务算，闲聊不算', () => {
  assert.equal(looksLikeTaskWork('帮我写个 systemd 服务'), true);
  assert.equal(looksLikeTaskWork('这个报错怎么解决？'), true);
  assert.equal(looksLikeTaskWork('解释一下快速排序'), true);
  assert.equal(looksLikeTaskWork('MCP是什么'), true);
  assert.equal(looksLikeTaskWork('今天好累啊'), false);
  assert.equal(looksLikeTaskWork('晚安'), false);
});
