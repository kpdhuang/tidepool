import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickDecisions, toDecision } from '../src/dashboard/decisions.js';
import type { EventRow } from '../src/dashboard/summary.js';

test('turn → 回了，ignore → 沉默，都带中文标签', () => {
  const reply = toDecision({ at: '2026-12-01T10:00:00.000Z', type: 'turn', reason: 'owner-chat', tier: 'fast', costCny: 0.001 });
  assert.equal(reply?.action, 'reply');
  assert.equal(reply?.label, '主人在聊');
  assert.ok((reply?.why ?? '').length > 0);

  const silent = toDecision({ at: '2026-12-01T10:00:01.000Z', type: 'ignore', reason: 'peak-mention-only', activity: 'peak', multiplier: 1 });
  assert.equal(silent?.action, 'silent');
  assert.equal(silent?.label, '峰价只回被叫');
  assert.equal(silent?.activity, 'peak');
});

test('ops / 坏时间 / 缺字段的不算判断', () => {
  assert.equal(toDecision({ at: '2026-12-01T10:00:00.000Z', type: 'ops', reason: 'ops' }), null);
  assert.equal(toDecision({ at: 'not-a-date', type: 'turn' }), null);
  assert.equal(toDecision({ type: 'turn' }), null);
});

test('按时间倒序并限量', () => {
  const rows: EventRow[] = [
    { at: '2026-12-01T10:00:00.000Z', type: 'turn', reason: 'owner-chat' },
    { at: '2026-12-01T10:02:00.000Z', type: 'ignore', reason: 'casual-miss' },
    { at: '2026-12-01T10:01:00.000Z', type: 'turn', reason: 'owner-question' },
    { at: '2026-12-01T10:03:00.000Z', type: 'ops', reason: 'ops' },
  ];
  const picked = pickDecisions(rows, 2);
  assert.equal(picked.length, 2);
  assert.equal(picked[0]?.reason, 'casual-miss');
  assert.equal(picked[1]?.reason, 'owner-question');
  assert.equal(pickDecisions(rows, 99).length, 3);
});
