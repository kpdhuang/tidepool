import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PolicyEngine } from '../src/policy/engine.js';
import { DEFAULT_POLICY_CONFIG } from '../src/policy/types.js';
import type { Message } from '../src/core/types.js';

const AT = new Date('2026-12-01T12:00:00.000Z'); // 20:00 北京时间，谷价
const GROUP = '1000000003';
const message: Message = {
  v: 1,
  id: 'p1',
  channel: 'mock',
  chatType: 'group',
  chatId: GROUP,
  senderId: '1000000004',
  text: '有人看比赛吗',
  mentions: [],
  at: AT.toISOString(),
};

function engine(): PolicyEngine {
  return new PolicyEngine(
    {
      ...DEFAULT_POLICY_CONFIG,
      profiles: {
        peak: { casualProbability: 0, maxPerHour: 6, tier: 'fast' },
        offpeak: { casualProbability: 1, maxPerHour: 18, tier: 'fast' },
      },
    },
    { clock: { now: () => AT }, random: () => 0 },
  );
}

test('吵架时不主动插话', () => {
  const decision = engine().decide({ message, capability: 'L0', spentTodayCny: 0, social: { occasion: 'argument' } });
  assert.equal(decision.action, 'ignore');
  assert.equal(decision.reason, 'argument-avoid');
});

test('不熟的群先听着，被叫才回', () => {
  const unfamiliar = engine().decide({ message, capability: 'L0', spentTodayCny: 0, social: { groupFamiliarity: 0.05 } });
  assert.equal(unfamiliar.action, 'ignore');
  assert.equal(unfamiliar.reason, 'unfamiliar-group');

  const familiar = engine().decide({ message, capability: 'L0', spentTodayCny: 0, social: { groupFamiliarity: 0.5 } });
  assert.equal(familiar.action, 'speak');
  assert.equal(familiar.reason, 'offpeak-casual');
});

test('有人接梗时更容易凑一句', () => {
  const policy = new PolicyEngine(
    {
      ...DEFAULT_POLICY_CONFIG,
      profiles: {
        peak: { casualProbability: 0, maxPerHour: 6, tier: 'fast' },
        offpeak: { casualProbability: 0.4, maxPerHour: 18, tier: 'fast' },
      },
    },
    { clock: { now: () => AT }, random: () => 0.5 },
  );
  const normal = policy.decide({ message, capability: 'L0', spentTodayCny: 0 });
  assert.equal(normal.action, 'ignore');
  assert.equal(normal.reason, 'casual-miss');
  const banter = policy.decide({ message, capability: 'L0', spentTodayCny: 0, social: { occasion: 'banter' } });
  assert.equal(banter.action, 'speak');
});

test('群里打听私事不接，主人私聊不拦', () => {
  const groupDecision = engine().decide({
    message,
    capability: 'L0',
    spentTodayCny: 0,
    social: { groupFamiliarity: 0.5, sensitive: true },
  });
  assert.equal(groupDecision.action, 'ignore');
  assert.equal(groupDecision.reason, 'boundary-topic');
});

test('沉默后被反复追问时，更愿意接话', () => {
  const policy = new PolicyEngine(
    {
      ...DEFAULT_POLICY_CONFIG,
      profiles: {
        peak: { casualProbability: 0, maxPerHour: 6, tier: 'fast' },
        offpeak: { casualProbability: 0.5, maxPerHour: 18, tier: 'fast' },
      },
    },
    { clock: { now: () => AT }, random: () => 0.6 },
  );
  const normal = policy.decide({ message, capability: 'L0', spentTodayCny: 0, social: { groupFamiliarity: 0.5 } });
  assert.equal(normal.action, 'ignore');
  assert.equal(normal.reason, 'casual-miss');
  const boosted = policy.decide({
    message,
    capability: 'L0',
    spentTodayCny: 0,
    social: { groupFamiliarity: 0.5, silenceRegret: 1 },
  });
  assert.equal(boosted.action, 'speak');
});
