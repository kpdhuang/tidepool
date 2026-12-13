import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ModelRouter } from '../src/app/model-router.js';
import { NeedLevelStore, readNeedLevel, writeNeedLevel } from '../src/app/need-level.js';
import { PolicyEngine } from '../src/policy/engine.js';
import { DEFAULT_MODEL_ROUTING, DEFAULT_POLICY_CONFIG } from '../src/policy/types.js';
import type { ModelTier } from '../src/policy/types.js';
import type { Message } from '../src/core/types.js';

const BOT = '1000000002';
const OWNER = '1000000001';

async function routerAt(
  now: Date,
  overrides: Partial<typeof DEFAULT_MODEL_ROUTING> = {},
  level: 'cheap' | 'standard' | 'best' = 'standard',
): Promise<{ router: ModelRouter; dir: string; setNow: (date: Date) => void }> {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-router-'));
  let current = now;
  const router = new ModelRouter({
    statePath: join(dir, 'model-router.json'),
    clock: { now: () => current },
    config: { ...DEFAULT_MODEL_ROUTING, ...overrides },
    level: () => level,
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

function routeWith(router: ModelRouter, text: string, tier?: ModelTier) {
  return router.route({ text, chatId: 'c', chatType: 'private', capability: 'L2', ...(tier !== undefined ? { tier } : {}), now: T0 });
}

test('群聊永远不走强档', async () => {
  const { router } = await routerAt(T0);
  const decision = router.route({
    text: '认真点 帮我看看',
    chatId: 'g1',
    chatType: 'group',
    capability: 'L0',
    tier: 'strong',
    now: T0,
  });
  assert.equal(decision.tier, 'fast');
});

test('这条消息要求认真才上强档，不提就按档位走', async () => {
  const { router } = await routerAt(T0);
  assert.equal(routeWith(router, '随便聊聊', 'strong').tier, 'fast');
  const upgraded = routeWith(router, '认真点，帮我仔细看看', 'fast');
  assert.equal(upgraded.tier, 'strong');
  assert.equal(upgraded.reason, 'need-quality');
});

test('要求简单时只约束输出长度，仍走便宜档', async () => {
  const { router } = await routerAt(T0, {}, 'best');
  const decision = routeWith(router, '简单说就行', 'fast');
  assert.equal(decision.tier, 'fast');
  assert.equal(decision.reason, 'need-brief');
  assert.equal(decision.style, 'brief');
});

test('档位=认真：需要组织的任务上强档', async () => {
  const { router } = await routerAt(T0, {}, 'best');
  const decision = routeWith(router, '帮我分析下这个方案值不值得做', 'fast');
  assert.equal(decision.tier, 'strong');
  assert.equal(decision.reason, 'need-best');
});

test('档位=认真：寒暄和一句话事实仍是低需求，不上强档', async () => {
  const { router } = await routerAt(T0, {}, 'best');
  assert.equal(routeWith(router, '今天天气怎么样', 'fast').reason, 'low-demand');
  assert.equal(routeWith(router, '早', 'fast').reason, 'low-demand');
  assert.equal(routeWith(router, '谢谢啦', 'fast').tier, 'fast');
});

test('档位=省钱：即使追问也走便宜档', async () => {
  const { router } = await routerAt(T0, {}, 'cheap');
  router.recordTurn({ chatId: 'c', chatType: 'private', tier: 'fast', at: T0, costCny: 0.003 });
  const decision = routeWith(router, '不对，重新想想', 'strong');
  assert.equal(decision.tier, 'fast');
  assert.equal(decision.reason, 'need-cheap');
});

test('档位=省钱时明确说"认真"仍然单条升级', async () => {
  const { router } = await routerAt(T0, {}, 'cheap');
  const decision = routeWith(router, '这次认真点', 'fast');
  assert.equal(decision.tier, 'strong');
  assert.equal(decision.reason, 'need-quality');
});

test('配额用完回落便宜档', async () => {
  const { router } = await routerAt(T0, { strongDailyLimit: 1 });
  const first = routeWith(router, '认真点', 'fast');
  assert.equal(first.tier, 'strong');
  router.recordTurn({ chatId: 'c', chatType: 'private', tier: 'strong', at: T0, costCny: 0.02 });
  const second = routeWith(router, '认真点 再来', 'fast');
  assert.equal(second.tier, 'fast');
  assert.equal(second.reason, 'strong-quota');
});

test('并发强档预占：调用没结算前也算进上限', async () => {
  const { router } = await routerAt(T0, { strongCostCapCny: 0.1, strongDailyLimit: 5 });
  const first = router.reserveStrong();
  const second = router.reserveStrong();
  assert.equal(routeWith(router, '认真点', 'fast').reason, 'strong-quota');
  second?.();
  assert.equal(routeWith(router, '认真点', 'fast').tier, 'strong');
  first?.();
  first?.(); // 重复释放不应把预占减成负数
  assert.equal(routeWith(router, '认真点', 'fast').tier, 'strong');
});

test('按钱封顶，超了就回落', async () => {
  const { router } = await routerAt(T0, { strongCostCapCny: 0.1 });
  router.recordTurn({ chatId: 'c', chatType: 'private', tier: 'strong', at: T0, costCny: 0.2 });
  const decision = routeWith(router, '认真点', 'fast');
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
    text: '认真点',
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

test('需求档位：文件往返与非法值兜底', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-need-'));
  const file = join(dir, 'need-level.json');
  assert.equal(await readNeedLevel(file), 'standard');
  await writeNeedLevel(file, 'best');
  assert.equal(await readNeedLevel(file), 'best');

  const store = new NeedLevelStore(file);
  await store.load();
  assert.equal(store.current(), 'best');
  await store.set('cheap');
  assert.equal(store.current(), 'cheap');
  assert.equal(await readNeedLevel(file), 'cheap');
});

test('策略层：档位由需求决定，用户输入里不出现模型名', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-policy-'));
  const store = new NeedLevelStore(join(dir, 'need-level.json'));
  await store.load();
  const router = new ModelRouter({
    statePath: join(dir, 'model-router.json'),
    clock: { now: () => T0 },
    config: DEFAULT_MODEL_ROUTING,
    level: () => store.current(),
  });
  await router.load();
  const engine = new PolicyEngine(
    { ...DEFAULT_POLICY_CONFIG, botId: BOT, aliases: ['她'] },
    { clock: { now: () => T0 }, random: () => 0, router },
  );

  const question = engine.decide({ message: message({ text: '今天天气怎么样？' }), capability: 'L2', spentTodayCny: 0 });
  assert.equal(question.action, 'speak');
  assert.equal(question.tier, 'fast');

  const upgraded = engine.decide({ message: message({ text: '认真点，帮我分析下' }), capability: 'L2', spentTodayCny: 0 });
  assert.equal(upgraded.tier, 'strong');
  assert.equal(upgraded.reason, 'need-quality');

  await store.set('best');
  const best = engine.decide({ message: message({ text: '帮我分析下这个方案值不值得做' }), capability: 'L2', spentTodayCny: 0 });
  assert.equal(best.tier, 'strong');

  const trivial = engine.decide({ message: message({ text: '今天天气怎么样？' }), capability: 'L2', spentTodayCny: 0 });
  assert.equal(trivial.tier, 'fast');
});
