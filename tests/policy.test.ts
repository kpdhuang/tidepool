import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PolicyEngine,
  inWindow,
  minuteOfDay,
  nameMentioned,
} from '../src/policy/engine.js';
import { DEFAULT_POLICY_CONFIG } from '../src/policy/types.js';
import type { Message } from '../src/core/types.js';

const owner = '1000000001';
const botId = '1000000002';
// 北京时间：12:00 = 峰价；01:00 = 谷底（且不在静默时段）；03:00 = 静默
const PEAK = '2026-12-01T02:00:00.000Z';
const OFFPEAK = '2026-11-30T17:00:00.000Z';
const QUIET = '2026-11-30T19:00:00.000Z';

function message(partial: Partial<Message>): Message {
  return {
    v: 1,
    id: 'm',
    channel: 'mock',
    chatType: 'private',
    chatId: 'c',
    senderId: owner,
    text: '',
    mentions: [],
    at: '2026-12-01T00:00:00.000Z',
    ...partial,
  };
}

function engine(now: string, options: { random?: number; dailyCostCny?: number; minIntervalMs?: number } = {}) {
  const clock = { now: () => new Date(now) };
  return new PolicyEngine(
    {
      ...DEFAULT_POLICY_CONFIG,
      botId,
      aliases: ['她'],
      dailyCostCny: options.dailyCostCny ?? 1,
      minIntervalMs: options.minIntervalMs ?? 15_000,
    },
    { clock, random: () => options.random ?? 0 },
  );
}

test('时间窗口：跨午夜与分钟换算', () => {
  assert.equal(minuteOfDay(new Date(PEAK), 'Asia/Shanghai'), 10 * 60);
  assert.equal(inWindow(23 * 60 + 30, '22:00', '06:00'), true);
  assert.equal(inWindow(12 * 60, '22:00', '06:00'), false);
  assert.equal(inWindow(5 * 60, '22:00', '06:00'), true);
});

test('峰价时段：群聊没被叫就沉默', () => {
  const decision = engine(PEAK).decide({
    message: message({ chatType: 'group', text: '今天好热' }),
    capability: 'L0',
    spentTodayCny: 0,
  });
  assert.equal(decision.action, 'ignore');
  assert.equal(decision.reason, 'peak-mention-only');
});

test('被 @ 在峰价也回', () => {
  const decision = engine(PEAK).decide({
    message: message({ chatType: 'group', text: '在吗', mentions: [botId] }),
    capability: 'L0',
    spentTodayCny: 0,
  });
  assert.equal(decision.action, 'speak');
  assert.equal(decision.reason, 'group-called');
});

test('被叫名字在峰价也回', () => {
  const decision = engine(PEAK).decide({
    message: message({ chatType: 'group', text: '她今天怎么不说话' }),
    capability: 'L0',
    spentTodayCny: 0,
  });
  assert.equal(decision.action, 'speak');
  assert.equal(decision.reason, 'group-called');
});

test('谷底概率命中时主动接话，预算按价格放大', () => {
  const decision = engine(OFFPEAK, { random: 0 }).decide({
    message: message({ chatType: 'group', text: '随便聊聊' }),
    capability: 'L0',
    spentTodayCny: 0,
  });
  assert.equal(decision.action, 'speak');
  assert.equal(decision.reason, 'offpeak-casual');
  assert.equal(decision.budgetTokens, DEFAULT_POLICY_CONFIG.budgets.fast * 2);
});

test('谷底概率没命中时沉默', () => {
  const decision = engine(OFFPEAK, { random: 0.99 }).decide({
    message: message({ chatType: 'group', text: '随便聊聊' }),
    capability: 'L0',
    spentTodayCny: 0,
  });
  assert.equal(decision.action, 'ignore');
  assert.equal(decision.reason, 'casual-miss');
});

test('静默时段优先于谷底', () => {
  const decision = engine(QUIET, { random: 0 }).decide({
    message: message({ chatType: 'group', text: '随便聊聊' }),
    capability: 'L0',
    spentTodayCny: 0,
  });
  assert.equal(decision.action, 'ignore');
  assert.equal(decision.reason, 'quiet-hours');
});

test('限流：同一会话最小间隔内不重复接话', () => {
  const policy = engine(OFFPEAK, { random: 0, minIntervalMs: 60_000 });
  const first = policy.decide({
    message: message({ chatType: 'group', text: '一' }),
    capability: 'L0',
    spentTodayCny: 0,
  });
  const second = policy.decide({
    message: message({ chatType: 'group', text: '二' }),
    capability: 'L0',
    spentTodayCny: 0,
  });
  assert.equal(first.action, 'speak');
  assert.equal(second.action, 'ignore');
  assert.equal(second.reason, 'rate-limited');
});

test('L3 命令任何时段都放行', () => {
  const decision = engine(QUIET, { dailyCostCny: 0 }).decide({
    message: message({ text: '!restart dsh' }),
    capability: 'L3',
    spentTodayCny: 999,
  });
  assert.equal(decision.action, 'speak');
  assert.equal(decision.reason, 'owner-command');
});

test('主人私聊提问走 strong', () => {
  const decision = engine(PEAK).decide({
    message: message({ text: '这个电路怎么改' }),
    capability: 'L2',
    spentTodayCny: 0,
  });
  assert.equal(decision.action, 'speak');
  assert.equal(decision.tier, 'strong');
  assert.equal(decision.reason, 'owner-question');
});

test('陌生人私聊沉默', () => {
  const decision = engine(PEAK).decide({
    message: message({ senderId: '111111', text: '你好' }),
    capability: 'L0',
    spentTodayCny: 0,
  });
  assert.equal(decision.reason, 'stranger-silent');
});

test('称呼匹配', () => {
  assert.equal(nameMentioned('她在吗', ['她']), true);
  assert.equal(nameMentioned('这个群友在吗', ['她']), false);
  assert.equal(nameMentioned('今天好热', ['她']), false);
});

test('群白名单：不在名单里的群连 @ 都沉默', () => {
  const policy = new PolicyEngine(
    { ...DEFAULT_POLICY_CONFIG, botId, aliases: ['她'], allowedGroups: ['1000000003'] },
    { clock: { now: () => new Date(PEAK) }, random: () => 0 },
  );
  const decision = policy.decide({
    message: message({ chatType: 'group', chatId: '1000000004', text: '她在吗', mentions: [botId] }),
    capability: 'L0',
    spentTodayCny: 0,
  });
  assert.equal(decision.action, 'ignore');
  assert.equal(decision.reason, 'group-not-allowed');
});

test('白名单内的群正常按 @ 回复', () => {
  const policy = new PolicyEngine(
    { ...DEFAULT_POLICY_CONFIG, botId, aliases: ['她'], allowedGroups: ['1000000003'] },
    { clock: { now: () => new Date(PEAK) }, random: () => 0 },
  );
  const decision = policy.decide({
    message: message({ chatType: 'group', chatId: '1000000003', text: '在吗', mentions: [botId] }),
    capability: 'L0',
    spentTodayCny: 0,
  });
  assert.equal(decision.action, 'speak');
  assert.equal(decision.reason, 'group-called');
});

test('全角感叹号同样进入 L3', () => {
  const decision = engine(PEAK).decide({
    message: message({ text: '！status' }),
    capability: 'L3',
    spentTodayCny: 0,
  });
  assert.equal(decision.reason, 'owner-command');
});

test('峰价主人群里没被叫也沉默', () => {
  const decision = engine(PEAK).decide({
    message: message({ chatType: 'group', text: '今天好热' }),
    capability: 'L2',
    spentTodayCny: 0,
  });
  assert.equal(decision.action, 'ignore');
  assert.equal(decision.reason, 'peak-mention-only');
});

test('谷价主人群里可概率跟随话题', () => {
  const hit = engine(OFFPEAK, { random: 0 }).decide({
    message: message({ chatType: 'group', text: '今天好热' }),
    capability: 'L2',
    spentTodayCny: 0,
  });
  assert.equal(hit.action, 'speak');
  assert.equal(hit.reason, 'owner-group-casual');

  const miss = engine(OFFPEAK, { random: 0.9 }).decide({
    message: message({ chatType: 'group', text: '今天好热' }),
    capability: 'L2',
    spentTodayCny: 0,
  });
  assert.equal(miss.action, 'ignore');
  assert.equal(miss.reason, 'casual-miss');
});

test('谷价叫她必回', () => {
  const decision = engine(OFFPEAK, { random: 0.9 }).decide({
    message: message({ chatType: 'group', text: '她今天好热' }),
    capability: 'L2',
    spentTodayCny: 0,
  });
  assert.equal(decision.action, 'speak');
  assert.equal(decision.reason, 'owner-chat');
});

test('被叫后 60 秒内会跟话题，超时沉睡', () => {
  let now = new Date(PEAK);
  const engine = new PolicyEngine(
    {
      ...DEFAULT_POLICY_CONFIG,
      botId,
      aliases: ['她'],
      allowedGroups: ['1000000003'],
      followUpMs: 60_000,
      followUpProbability: 0.45,
      minIntervalMs: 15_000,
    },
    { clock: { now: () => new Date(now) }, random: () => 0 },
  );

  const called = engine.decide({
    message: message({ chatType: 'group', chatId: '1000000003', text: '在吗', mentions: [botId] }),
    capability: 'L0',
    spentTodayCny: 0,
  });
  assert.equal(called.action, 'speak');

  now = new Date(now.getTime() + 20_000);
  const follow = engine.decide({
    message: message({ chatType: 'group', chatId: '1000000003', text: '今天好热' }),
    capability: 'L0',
    spentTodayCny: 0,
  });
  assert.equal(follow.action, 'speak');
  assert.equal(follow.reason, 'topic-follow');

  now = new Date(now.getTime() + 120_000);
  const slept = engine.decide({
    message: message({ chatType: 'group', chatId: '1000000003', text: '还在吗' }),
    capability: 'L0',
    spentTodayCny: 0,
  });
  assert.equal(slept.action, 'ignore');
  assert.equal(slept.reason, 'peak-mention-only');
});


test('真实峰谷：工作日 10 点峰、12:30 谷、周末白天谷', () => {
  const at = (iso: string) => new PolicyEngine(DEFAULT_POLICY_CONFIG, {
    clock: { now: () => new Date(iso) },
    random: () => 0,
  }).activityAt(new Date(iso)).level;
  assert.equal(at('2026-12-01T02:00:00.000Z'), 'peak');    // 周二 10:00
  assert.equal(at('2026-12-01T04:30:00.000Z'), 'offpeak'); // 周二 12:30
  assert.equal(at('2026-12-01T07:00:00.000Z'), 'peak');    // 周二 15:00
  assert.equal(at('2026-12-05T02:00:00.000Z'), 'offpeak'); // 周六 10:00
});

test('主人刚叫过她：窗口内下一句接着说，不被概率丢掉', () => {
  const now = new Date(OFFPEAK);
  const engine = new PolicyEngine(
    {
      ...DEFAULT_POLICY_CONFIG,
      botId,
      aliases: ['她'],
      dailyCostCny: 1,
      minIntervalMs: 15_000,
      followUpMs: 60_000,
    },
    { clock: { now: () => new Date(now.getTime()) }, random: () => 0.99 },
  );

  const first = engine.decide({
    message: message({ chatType: 'group', chatId: 'g', text: '她出来' }),
    capability: 'L2',
    spentTodayCny: 0,
  });
  assert.equal(first.reason, 'owner-chat');

  // 5 秒后主人接着问 —— 还没到 15 秒的最小间隔，但这是同一段对话
  now.setTime(now.getTime() + 5_000);
  const follow = engine.decide({
    message: message({ chatType: 'group', chatId: 'g', text: '一加一等于几' }),
    capability: 'L2',
    spentTodayCny: 0,
  });
  assert.equal(follow.action, 'speak');
  assert.equal(follow.reason, 'owner-followup');

  // 窗口过去（> 60 秒）后再说话，就回到「随机接话」那条路
  now.setTime(now.getTime() + 61_000);
  const later = engine.decide({
    message: message({ chatType: 'group', chatId: 'g', text: '今天好热' }),
    capability: 'L2',
    spentTodayCny: 0,
  });
  assert.equal(later.action, 'ignore');
  assert.equal(later.reason, 'casual-miss');
});

test('别人说话时，主人刚叫过她也不会替主人接', () => {
  const now = new Date(OFFPEAK);
  const engine = new PolicyEngine(
    {
      ...DEFAULT_POLICY_CONFIG,
      botId,
      aliases: ['她'],
      minIntervalMs: 15_000,
    },
    { clock: { now: () => new Date(now.getTime()) }, random: () => 0.99 },
  );
  engine.decide({
    message: message({ chatType: 'group', chatId: 'g', text: '她出来' }),
    capability: 'L2',
    spentTodayCny: 0,
  });
  now.setTime(now.getTime() + 5_000);
  const other = engine.decide({
    message: message({ chatType: 'group', chatId: 'g', senderId: '999999', text: '今天好热' }),
    capability: 'L0',
    spentTodayCny: 0,
  });
  assert.equal(other.action, 'ignore');
});

test('管理员只能下指令，普通聊天仍是 L0', async () => {
  const { resolveCapability, isAdmin, isOwner } = await import('../src/core/policy.js');
  const identity = { ownerIds: ['1001'], adminIds: ['2002'] };
  const msg = (senderId: string, text: string, chatType: 'private' | 'group' = 'private') => message({ senderId, text, chatType });

  assert.equal(resolveCapability(msg('1001', '你好'), identity), 'L2');
  assert.equal(resolveCapability(msg('1001', '!status'), identity), 'L3');
  assert.equal(resolveCapability(msg('2002', '你好', 'private'), identity), 'L2');
  assert.equal(resolveCapability(msg('2002', '你好', 'group'), identity), 'L0');
  assert.equal(resolveCapability(msg('2002', '!status'), identity), 'L3');
  assert.equal(resolveCapability(msg('3003', '!status'), identity), 'L0');
  assert.equal(isAdmin(msg('2002', 'x'), identity), true);
  assert.equal(isAdmin(msg('1001', 'x'), identity), false);
  assert.equal(isOwner(msg('2002', 'x'), identity), false);
});

test('话题跟随有轮数上限，接够了就闭环收尾', () => {
  let now = new Date(PEAK);
  const engine = new PolicyEngine(
    {
      ...DEFAULT_POLICY_CONFIG,
      botId,
      aliases: ['她'],
      allowedGroups: ['1000000003'],
      followUpMs: 60_000,
      followUpProbability: 1,
      maxEngagedTurns: 2,
      minIntervalMs: 0,
    },
    { clock: { now: () => new Date(now) }, random: () => 0 },
  );

  const called = engine.decide({
    message: message({ chatType: 'group', chatId: '1000000003', text: '在吗', mentions: [botId] }),
    capability: 'L0',
    spentTodayCny: 0,
  });
  assert.equal(called.action, 'speak');

  for (let i = 0; i < 2; i += 1) {
    now = new Date(now.getTime() + 10_000);
    const follow = engine.decide({
      message: message({ chatType: 'group', chatId: '1000000003', text: '接着说 ' + i }),
      capability: 'L0',
      spentTodayCny: 0,
    });
    assert.equal(follow.reason, 'topic-follow');
  }

  now = new Date(now.getTime() + 10_000);
  const closed = engine.decide({
    message: message({ chatType: 'group', chatId: '1000000003', text: '还接吗' }),
    capability: 'L0',
    spentTodayCny: 0,
  });
  assert.equal(closed.action, 'ignore');
  assert.equal(closed.reason, 'topic-closed');
});


test('换 bot 账号后 setBotId 能重新识别 @', async () => {
  const { PolicyEngine } = await import('../src/policy/engine.js');
  const { DEFAULT_POLICY_CONFIG } = await import('../src/policy/types.js');
  const now = new Date('2026-12-01T02:00:00.000Z');
  const engine = new PolicyEngine(
    { ...DEFAULT_POLICY_CONFIG, botId: '1000000002' },
    { clock: { now: () => now }, random: () => 0.99 },
  );
  const message = {
    v: 1 as const,
    id: 'm1',
    channel: 'mock' as const,
    chatType: 'group' as const,
    chatId: '1000000003',
    senderId: '1000000001',
    text: '在吗',
    mentions: ['1000000004'],
    at: now.toISOString(),
  };
  const before = engine.decide({ message, capability: 'L2', spentTodayCny: 0 });
  assert.equal(before.action, 'ignore');
  engine.setBotId('1000000004');
  const after = engine.decide({ message, capability: 'L2', spentTodayCny: 0 });
  assert.equal(after.action, 'speak');
});

test('沉默时段放行群聊：开关打开后按谷时接话', () => {
  const off = engine(QUIET, { random: 0 }).decide({
    message: message({ chatType: 'group', text: '随便聊聊' }),
    capability: 'L0',
    spentTodayCny: 0,
  });
  assert.equal(off.reason, 'quiet-hours');

  const on = engine(QUIET, { random: 0 }).decide({
    message: message({ chatType: 'group', text: '随便聊聊' }),
    capability: 'L0',
    spentTodayCny: 0,
    allowQuietGroup: true,
  });
  assert.equal(on.action, 'speak');
  assert.equal(on.reason, 'offpeak-casual');
});

test('话题窗口：被叫后有效，过期失效', () => {
  let now = new Date(PEAK);
  const engine = new PolicyEngine(
    { ...DEFAULT_POLICY_CONFIG, botId, aliases: ['她'], allowedGroups: ['1000000003'], followUpMs: 300_000 },
    { clock: { now: () => new Date(now) }, random: () => 0 },
  );
  assert.equal(engine.inEngagedWindow('1000000003'), false);
  engine.decide({
    message: message({ chatType: 'group', chatId: '1000000003', text: '鱼鱼', mentions: [botId] }),
    capability: 'L0',
    spentTodayCny: 0,
  });
  assert.equal(engine.inEngagedWindow('1000000003'), true);
  now = new Date(now.getTime() + 301_000);
  assert.equal(engine.inEngagedWindow('1000000003'), false);
});
