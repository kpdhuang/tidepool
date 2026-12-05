import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_INITIATIVE,
  buildInitiativePrompt,
  checkGate,
  pickInitiative,
  type InitiativeCandidate,
  type InitiativeGate,
} from '../src/app/initiative.js';

const NOW = new Date('2026-12-01T12:00:00.000Z');
const minutesAgo = (m: number): number => NOW.getTime() - m * 60_000;

function gate(overrides: Partial<InitiativeGate> = {}): InitiativeGate {
  return {
    now: NOW,
    config: DEFAULT_INITIATIVE,
    quiet: false,
    initiatedToday: 0,
    spentTodayCny: 0,
    initiativeSpentCny: 0,
    dailyCostCny: 1,
    lastOwnerMessageAt: minutesAgo(300),
    ...overrides,
  };
}

test('默认状态下可以主动', () => {
  assert.deepEqual(checkGate(gate()), { ok: true });
});

test('各道闸门都会拦下来并给出原因', () => {
  assert.equal(checkGate(gate({ config: { ...DEFAULT_INITIATIVE, enabled: false } })).ok, false);
  assert.equal(checkGate(gate({ quiet: true })).ok, false);
  assert.equal(checkGate(gate({ initiatedToday: 4 })).ok, false);
  assert.equal(checkGate(gate({ lastInitiatedAt: minutesAgo(30) })).ok, false);
  assert.equal(checkGate(gate({ initiativeSpentCny: 0.4 })).ok, false);
  assert.equal(checkGate(gate({ spentTodayCny: 1.2, initiativeSpentCny: 0 })).ok, false);
  assert.equal(checkGate(gate({ lastOwnerMessageAt: minutesAgo(30) })).ok, false);
  assert.equal(checkGate(gate({ lastOwnerMessageAt: minutesAgo(30), config: { ...DEFAULT_INITIATIVE, activeSuppressMinutes: 0 } })).ok, true);
});

test('刚好卡在边界上：间隔够、预算没到就能主动', () => {
  assert.equal(checkGate(gate({ lastInitiatedAt: minutesAgo(120) })).ok, true);
  assert.equal(checkGate(gate({ initiativeSpentCny: 0.29 })).ok, true);
  assert.equal(checkGate(gate({ lastOwnerMessageAt: minutesAgo(91) })).ok, true);
});

test('按权重挑，太弱的不选，全弱则返回 null', () => {
  const candidates: InitiativeCandidate[] = [
    { source: 'silence', material: '5 小时', weight: 0.0 },
    { source: 'memory', material: '一起看过海', weight: 0.6 },
    { source: 'unfinished', material: '项目怎么样了', weight: 0.8 },
  ];
  assert.equal(pickInitiative(candidates, () => 0)?.source, 'memory');
  assert.equal(pickInitiative(candidates, () => 0.99)?.source, 'unfinished');
  assert.equal(pickInitiative([{ source: 'memory', material: 'x', weight: 0.1 }]), null);
  assert.equal(pickInitiative([]), null);
});

test('不同来源的提示词不一样', () => {
  const silence = buildInitiativePrompt({ source: 'silence', material: '5 小时', weight: 1 });
  assert.ok(silence.user.includes('5 小时'));
  const unfinished = buildInitiativePrompt({ source: 'unfinished', material: '项目怎么样了', weight: 1 });
  assert.ok(unfinished.user.includes('项目怎么样了'));
  assert.ok(unfinished.user.includes('别催'));
  assert.ok(buildInitiativePrompt({ source: 'memory', material: 'x', weight: 1 }).system.includes('20 字'));
});
