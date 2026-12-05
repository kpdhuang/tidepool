import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeTuning } from '../src/app/tuning.js';
import type { AgentEvent } from '../src/app/event-store.js';
import type { ReplyOutcome } from '../src/app/reply-outcome.js';

const now = new Date('2026-12-03T12:00:00Z');
const current = { followUpProbability: 0.85, maxEngagedTurns: 8, followUpMs: 300_000 };
const event = (reason: string): AgentEvent => ({
  v: 1, at: now.toISOString(), type: 'ignore', chatId: 'g', reason,
});

test('跟话 miss 多时提高概率', () => {
  const events = [
    ...Array.from({ length: 10 }, () => event('topic-follow')),
    ...Array.from({ length: 20 }, () => event('topic-follow-miss')),
  ];
  const result = computeTuning({ events, outcomes: [], current, now });
  assert.ok((result.overrides.followUpProbability ?? 0) > 0.85);
});

test('样本不足不动参数', () => {
  const result = computeTuning({ events: [event('topic-follow')], outcomes: [], current, now });
  assert.deepEqual(result.overrides, {});
});

test('话题收尾多时放宽最大轮数', () => {
  const events = [
    ...Array.from({ length: 4 }, () => event('topic-follow')),
    ...Array.from({ length: 4 }, () => event('topic-closed')),
  ];
  const result = computeTuning({ events, outcomes: [], current, now });
  assert.equal(result.overrides.maxEngagedTurns, 10);
});

test('结果文件为空时不报错', () => {
  const result = computeTuning({ events: [], outcomes: [] as ReplyOutcome[], current, now });
  assert.equal(result.metrics.events, 0);
  assert.deepEqual(result.overrides, {});
});
