import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ModelRouter } from '../src/app/model-router.js';
import { PolicyEngine } from '../src/policy/engine.js';
import { DEFAULT_POLICY_CONFIG, DEFAULT_MODEL_ROUTING } from '../src/policy/types.js';
import type { Message } from '../src/core/types.js';

const BOT = '1000000002';
const OWNER = '1000000001';

async function routerAt(
  now: Date,
  overrides: Partial<typeof DEFAULT_MODEL_ROUTING> = {},
): Promise<{ router: ModelRouter; dir: string; setNow: (date: Date) => void }> {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-router-'));
  let current = now;
  const router = new ModelRouter({
    statePath: join(dir, 'model-router.json'),
    clock: { now: () => current },
    config: { ...DEFAULT_MODEL_ROUTING, upgradeKeywords: ['用gpt'], ...overrides },
  });
  await router.load();
  return { router, dir, setNow: (date: Date) => { current = date; } };
}

function message(partial: Partial<Message> = {}): Message {
  return {
    v: 1,
    id: 'm',
    channel: 'mock',
    chatType: 'private',
    chatId: 'c',
    senderId: OWNER,
    text: '',
    mentions: [],
    at: '2026-12-13T06:00:00.000Z',
    ...partial,
  };
}

const T0 = new Date('2026-12-13T06:00:00.000Z'); // 14:00 北京时间（峰价）

test('群聊永远不走强档', async () => {
  const { router } = await routerAt(T0);
  const decision = router.route({
    text: '用gpt 帮我看看',
    chatId: 'g1',
    chatType: 'group',
    capability: 'L0',
    tier: 'strong',
    now: T0,
  });
  assert.equal(decision.tier, 'fast');
});

test('主人明确要求升级才上强档', async () => {
  const { router } = await routerAt(T0);
  assert.equal(
    router.route({ text: '随便聊聊', chatId: 'c', chatType: 'private', capability: 'L2', tier: 'strong', now: T0 }).tier,
    'fast',
  );
  const upgraded = router.route({
    text: '用gpt 仔细想想',
    chatId: 'c',
    chatType: 'private',
    capability: 'L2',
    tier: 'fast',
    now: T0,
  });
  assert.equal(upgraded.tier, 'strong');
  assert.equal(upgraded.reason, 'explicit-upgrade');
});

test('配额用完回落便宜档', async () => {
  const { router } = await routerAt(T0, { strongDailyLimit: 1 });
  const first = router.route({
    text: '用gpt',
    chatId: 'c',
    chatType: 'private',
    capability: 'L2',
    tier: 'fast',
    now: T0,
  });
  assert.equal(first.tier, 'strong');
  router.recordTurn({ chatId: 'c', chatType: 'private', tier: 'strong', at: T0, costCny: 0.02 });
  const second = router.route({
    text: '用gpt 再来',
    chatId: 'c',
    chatType: 'private',
    capability: 'L2',
    tier: 'fast',
    now: T0,
  });
  assert.equal(second.tier, 'fast');
  assert.equal(second.reason, 'strong-quota');
});

test('按钱封顶，超了就回落', async () => {
  const { router } = await routerAt(T0, { strongCostCapCny: 0.1 });
  router.recordTurn({ chatId: 'c', chatType: 'private', tier: 'strong', at: T0, costCny: 0.2 });
  const decision = router.route({
    text: '用gpt',
    chatId: 'c',
    chatType: 'private',
    capability: 'L2',
    tier: 'fast',
    now: T0,
  });
  assert.equal(decision.tier, 'fast');
  assert.equal(decision.reason, 'strong-quota');
});

test('上一轮便宜档没答好，追问窗口内升级一次', async () => {
  const { router, setNow } = await routerAt(T0);
  router.recordTurn({ chatId: 'c', chatType: 'private', tier: 'fast', at: T0, costCny: 0.003 });

  const soon = new Date(T0.getTime() + 60_000);
  setNow(soon);
  const escalated = router.route({
    text: '不对，重新想想',
    chatId: 'c',
    chatType: 'private',
    capability: 'L2',
    tier: 'fast',
    now: soon,
  });
  assert.equal(escalated.tier, 'strong');
  assert.equal(escalated.reason, 'escalation');

  const later = new Date(T0.getTime() + 30 * 60_000);
  const second = router.route({
    text: '不对，重新想想',
    chatId: 'c',
    chatType: 'private',
    capability: 'L2',
    tier: 'fast',
    now: later,
  });
  assert.equal(second.tier, 'fast');
});

test('配额按天重置', async () => {
  const { router } = await routerAt(T0, { strongDailyLimit: 1 });
  router.recordTurn({ chatId: 'c', chatType: 'private', tier: 'strong', at: T0, costCny: 0.02 });
  const tomorrow = new Date(T0.getTime() + 24 * 3600_000);
  const decision = router.route({
    text: '用gpt',
    chatId: 'c',
    chatType: 'private',
    capability: 'L2',
    tier: 'fast',
    now: tomorrow,
  });
  assert.equal(decision.tier, 'strong');
});

test('状态落盘：重启后当天配额不清零', async () => {
  const { router, dir } = await routerAt(T0, { strongDailyLimit: 2 });
  router.recordTurn({ chatId: 'c', chatType: 'private', tier: 'strong', at: T0, costCny: 0.02 });
  await router.flush();

  const doc = JSON.parse(await readFile(join(dir, 'model-router.json'), 'utf8')) as { strongCalls: number };
  assert.equal(doc.strongCalls, 1);

  const rebooted = new ModelRouter({
    statePath: join(dir, 'model-router.json'),
    clock: { now: () => T0 },
    config: { ...DEFAULT_MODEL_ROUTING, strongDailyLimit: 2 },
  });
  await rebooted.load();
  assert.equal(rebooted.snapshot().strongCalls, 1);
});

test('策略层：主人普通提问走便宜档，明确要求才升强档', async () => {
  const { router } = await routerAt(T0);
  const engine = new PolicyEngine(
    { ...DEFAULT_POLICY_CONFIG, botId: BOT, aliases: ['她'] },
    { clock: { now: () => T0 }, random: () => 0, router },
  );

  const question = engine.decide({
    message: message({ text: '今天天气怎么样？' }),
    capability: 'L2',
    spentTodayCny: 0,
  });
  assert.equal(question.action, 'speak');
  assert.equal(question.tier, 'fast');

  const upgraded = engine.decide({
    message: message({ text: '用gpt 帮我认真推理一下' }),
    capability: 'L2',
    spentTodayCny: 0,
  });
  assert.equal(upgraded.tier, 'strong');
  assert.equal(upgraded.reason, 'explicit-upgrade');
  assert.ok((upgraded.budgetTokens ?? 0) >= DEFAULT_POLICY_CONFIG.budgets.strong);
});
