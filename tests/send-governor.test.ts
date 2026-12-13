import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DEFAULT_GOVERNOR, SendGovernor, decideSend } from '../src/app/send-governor.js';

const base = {
  now: 1_000_000,
  chatType: 'private' as const,
  chatId: 'c1',
  text: '一条足够长的消息',
  day: '2026-12-02',
  paused: false,
  config: DEFAULT_GOVERNOR,
  random: () => 0.5,
};
interface State {
  day: string;
  count: number;
  lastByChat: Record<string, number>;
  global: number[];
  texts: Record<string, number>;
  recent: Array<{ at: number; image: boolean; link: boolean }>;
  hourly: Record<string, number[]>;
}
const state = (): State => ({ day: '2026-12-02', count: 0, lastByChat: {}, global: [], texts: {}, recent: [], hourly: {} });

test('正常情况放行', () => {
  assert.deepEqual(decideSend(state(), base), { action: 'send' });
});

test('暂停标记优先', () => {
  assert.deepEqual(decideSend(state(), { ...base, paused: true }), { action: 'skip', reason: 'paused' });
});

test('24 小时内同一条长文本只发一次', () => {
  const s = state();
  s.texts[base.text] = base.now - 1000;
  assert.deepEqual(decideSend(s, base), { action: 'skip', reason: 'duplicate' });
});

test('短句不做去重', () => {
  const s = state();
  s.texts['嗯'] = base.now - 1000;
  assert.deepEqual(decideSend(s, { ...base, text: '嗯' }), { action: 'send' });
});

test('每分钟上限会等待', () => {
  const s = state();
  s.global = [base.now - 30_000, base.now - 10_000, base.now - 5_000, base.now - 1_000];
  const decision = decideSend(s, base);
  assert.equal(decision.action, 'wait');
  if (decision.action === 'wait') assert.ok(decision.waitMs > 0);
});

test('同一会话间隔不够会等待', () => {
  const s = state();
  s.lastByChat.c1 = base.now - 1_000;
  const decision = decideSend(s, base);
  assert.equal(decision.action, 'wait');
  if (decision.action === 'wait') assert.equal(decision.reason, 'chat-gap');
});

test('每日上限后不再发', () => {
  const s = state();
  s.count = DEFAULT_GOVERNOR.dailyCap;
  assert.deepEqual(decideSend(s, base), { action: 'skip', reason: 'daily-cap' });
});

test('跨天后计数清零（由 record 重置，决策只看当天）', () => {
  const s = state();
  s.day = '2026-12-01';
  s.count = 999;
  assert.deepEqual(decideSend(s, base), { action: 'send' });
});

test('同一条回复的后续分段不套用会话间隔', () => {
  const s = state();
  s.lastByChat.c1 = base.now - 1_000;
  assert.deepEqual(decideSend(s, { ...base, burst: true }), { action: 'send' });
});

test('分段仍然受图片上限约束', () => {
  const s = state();
  s.recent = [{ at: base.now - 1_000, image: true, link: false }];
  assert.deepEqual(
    decideSend(s, { ...base, text: '', hasImage: true, burst: true }),
    { action: 'skip', reason: 'image-cap' },
  );
});

test('等待重试不会因为重新抽间隔而丢消息', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-governor-'));
  const path = join(dir, 'send-state.json');
  await writeFile(
    path,
    JSON.stringify({
      day: '2026-12-02',
      count: 0,
      lastByChat: { c1: base.now - 1_000 },
      global: [],
      texts: {},
      recent: [],
    }),
  );
  // 旧实现每次重试都重新抽间隔，第二次/第三次可能抽到更大值，等完反而放弃发送
  const draws = [0.5, 0.7, 0.99];
  let draw = 0;
  let now = base.now;
  const waits: number[] = [];
  const governor = new SendGovernor({
    statePath: path,
    healthPath: join(dir, 'health.json'),
    config: { pausedFlags: [] },
    now: () => now,
    random: () => draws[draw++] ?? 0.99,
    pause: async (ms) => {
      waits.push(ms);
      now += ms;
    },
  });

  assert.equal(await governor.gate('private', 'c1', '第二条独立消息'), true);
  assert.equal(waits.length, 1);
});

test('10 分钟窗口内超过上限就跳过', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-burst-'));
  const path = join(dir, 'state.json');
  const now = 1_000_000;
  const governor = new SendGovernor({
    statePath: path,
    healthPath: join(dir, 'health.json'),
    now: () => now,
    config: { pausedFlags: [], burstMax: 2, burstWindowMs: 600_000, privateGapMs: [0, 0], groupGapMs: [0, 0], perMinute: 99 },
  });
  assert.equal(await governor.gate('private', 'c1', '第一条'), true);
  await governor.record('private', 'c1', '第一条');
  assert.equal(await governor.gate('private', 'c1', '第二条'), true);
  await governor.record('private', 'c1', '第二条');
  assert.equal(await governor.gate('private', 'c1', '第三条'), false);
  await rm(dir, { recursive: true, force: true });
});

test('治理内核视图：send/wait/skip → allow/defer/deny', async () => {
  const { toGovernanceVerdict } = await import('../src/app/send-governor.js');
  assert.deepEqual(toGovernanceVerdict({ action: 'send' }), { outcome: 'allow' });
  assert.deepEqual(toGovernanceVerdict({ action: 'wait', waitMs: 1_000, reason: 'chat-gap' }), {
    outcome: 'defer',
    waitMs: 1_000,
    reason: 'chat-gap',
  });
  assert.deepEqual(toGovernanceVerdict({ action: 'skip', reason: 'duplicate' }), {
    outcome: 'deny',
    reason: 'duplicate',
  });
});

test('burst 按会话算：私聊连聊不挤占群里的额度', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-burst-chat-'));
  const path = join(dir, 'state.json');
  const now = 1_000_000;
  const governor = new SendGovernor({
    statePath: path,
    healthPath: join(dir, 'health.json'),
    now: () => now,
    config: {
      pausedFlags: [],
      burstMax: 2,
      burstWindowMs: 600_000,
      privateGapMs: [0, 0],
      groupGapMs: [0, 0],
      perMinute: 99,
      chatHourlyCap: { private: 99, group: 99 },
    },
  });

  for (const text of ['一', '二', '三']) {
    await governor.gate('private', 'c1', text);
    await governor.record('private', 'c1', text);
  }
  assert.equal(await governor.gate('private', 'c1', '第四条'), false);

  // 同一个 10 分钟窗口里，群里没发过，照常能发
  assert.equal(await governor.gate('group', 'g1', '群里第一句'), true);
  await rm(dir, { recursive: true, force: true });
});

test('同一回复的后续分段不被每分钟上限拖慢', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-burst-seg-'));
  const path = join(dir, 'state.json');
  const now = 1_000_000;
  const governor = new SendGovernor({
    statePath: path,
    healthPath: join(dir, 'health.json'),
    now: () => now,
    config: {
      pausedFlags: [],
      perMinute: 1,
      burstMax: 2,
      privateGapMs: [0, 0],
      groupGapMs: [0, 0],
      chatHourlyCap: { private: 99, group: 99 },
    },
  });

  await governor.gate('group', 'g', '第一段');
  await governor.record('group', 'g', '第一段');
  // 第二段是同一句回复的延续：不该被 per-minute 卡住
  assert.equal(await governor.gate('group', 'g', '第二段', { burst: true }), true);
  await rm(dir, { recursive: true, force: true });
});

test('分段不重复计入每小时上限', () => {
  const s = state();
  s.hourly['c1'] = [base.now - 1_000, base.now - 2_000, base.now - 3_000];
  const config = { ...DEFAULT_GOVERNOR, chatHourlyCap: { private: 2, group: 12 } };
  assert.deepEqual(decideSend(s, { ...base, config }), { action: 'skip', reason: 'chat-hourly' });
  // 同一条回复的后续分段不算「新开一条」
  assert.deepEqual(decideSend(s, { ...base, config, burst: true }), { action: 'send' });
});

test('主人私聊 bypass 后，分条发得再密也不会沉默', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-bypass-'));
  const path = join(dir, 'state.json');
  const now = 1_000_000;
  const governor = new SendGovernor({
    statePath: path,
    healthPath: join(dir, 'health.json'),
    now: () => now,
    random: () => 0.5,
    pause: async () => undefined,
    config: { pausedFlags: [], privateGapMs: [0, 0], dedupeMs: 0 },
  });
  for (let i = 0; i < 40; i += 1) {
    const text = `第${i}句，这是一条足够长的回复。`;
    assert.equal(
      await governor.gate('private', 'c1', text, {}, { bypassSoftCaps: true, bypassDedupe: true, maxWaitMs: 0 }),
      true,
    );
    await governor.record('private', 'c1', text);
  }
  await rm(dir, { recursive: true, force: true });
});
