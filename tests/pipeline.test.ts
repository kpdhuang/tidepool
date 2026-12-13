import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { FakeModel } from '../src/adapters/model-fake.js';
import { MockTransport } from '../src/adapters/transport-mock.js';
import { FixedClock } from '../src/adapters/clock-fixed.js';
import { JsonStorage } from '../src/adapters/storage-json.js';
import { Agent } from '../src/app/agent.js';
import { ModelRegistry } from '../src/app/model-registry.js';
import { PolicyEngine } from '../src/policy/engine.js';
import { DEFAULT_POLICY_CONFIG } from '../src/policy/types.js';
import type { MemoryRecord, Message } from '../src/core/types.js';
import type { VisionPort } from '../src/ports/vision.js';
import type { AutonomyResult } from '../src/autonomy/loop.js';
import { OpsHandler } from '../src/app/ops.js';
import type { BilibiliReader } from '../src/adapters/bilibili/reader.js';
import type { StickerPipeline } from '../src/stickers/pipeline.js';
import type { LocalAsr } from '../src/adapters/asr/local.js';
import { assertMessage } from '../src/core/validate.js';
import { RecentStore } from '../src/app/recent-store.js';
import { writeMemoryMode } from '../src/app/memory-mode.js';
import { writeQuietChat } from '../src/app/quiet-chat.js';
import { DEFAULT_SCHEDULE } from '../src/app/schedule.js';
import type { ScheduleConfig } from '../src/app/schedule.js';
import { CANNED } from '../src/app/canned.js';

const owner = '1000000001';
const botId = '1000000002';
// 2026-12-01T04:00Z = 北京时间 12:00，峰价
const PEAK = '2026-12-01T02:00:00.000Z';

async function loadFixture(name: string): Promise<Message[]> {
  const raw = JSON.parse(await readFile(join(process.cwd(), 'tests', 'fixtures', name), 'utf8')) as unknown;
  const list = raw as unknown[];
  return list.map((item) => {
    assertMessage(item);
    return item;
  });
}

interface AgentOptions {
  groupReplyOnMention?: boolean;
  dailyCostCny?: number;
  vision?: VisionPort;
  autonomy?: (task: string) => Promise<AutonomyResult>;
  ops?: OpsHandler;
  bilibili?: BilibiliReader;
  stickers?: StickerPipeline;
  botId?: string;
  aliases?: string[];
  asr?: LocalAsr;
  /** 短期记录目录；不传就是各用各的临时目录（相当于重启失忆） */
  recentDir?: string;
  /** 记忆模式文件；不传就用临时文件（默认聊天模式） */
  memoryModePath?: string;
  /** 沉默时段开关文件；不传就用临时文件（默认沉默） */
  quietChatPath?: string;
  /** 当前时间（默认 PEAK） */
  now?: string;
  /** 时段表；不传就不启用上下班/沉默时段行为 */
  schedule?: ScheduleConfig;
  /** 话题跟随概率（默认 0.6；测试里设 1 保证确定性） */
  followUpProbability?: number;
  /** 「找张图」用的假图搜 */
  imageSearch?: { search(query: string, limit?: number): Promise<{ url: string; title?: string }[]> };
}

async function makeAgent(messages: Message[], options: AgentOptions = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-test-'));
  const transport = new MockTransport(messages);
  const fake = new FakeModel();
  const models = new ModelRegistry({ local: fake, fast: fake, strong: fake }, fake);
  const storage = new JsonStorage(join(dir, 'memory.json'));
  const clock = new FixedClock(new Date(options.now ?? PEAK));
  const policy = new PolicyEngine(
    {
      ...DEFAULT_POLICY_CONFIG,
      botId,
      aliases: ['她'],
      groupReplyOnMention: options.groupReplyOnMention ?? true,
      dailyCostCny: options.dailyCostCny ?? 1,
      ...(options.followUpProbability !== undefined ? { followUpProbability: options.followUpProbability } : {}),
    },
    { clock, random: () => 0.99 },
  );
  const agent = new Agent({
    transport,
    models,
    storage,
    clock,
    identity: { ownerIds: [owner] },
    policy,
    vision: options.vision,
    autonomy: options.autonomy,
    ops: options.ops,
    bilibili: options.bilibili,
    stickers: options.stickers,
    botId: options.botId ?? '1000000002',
    aliases: options.aliases ?? ['她'],
    asr: options.asr,
    ...(options.recentDir !== undefined
      ? { recentStore: new RecentStore({ dir: options.recentDir }) }
      : {}),
    memoryModePath: options.memoryModePath ?? join(dir, 'memory-mode.json'),
    quietChatPath: options.quietChatPath ?? join(dir, 'quiet-chat.json'),
    ...(options.schedule !== undefined ? { schedule: options.schedule } : {}),
    ...(options.imageSearch !== undefined ? { imageSearch: options.imageSearch } : {}),
  });
  return { agent, transport, fake, storage };
}

test('私聊回放：提问与命令都会被处理', async () => {
  const messages = await loadFixture('private.json');
  const { agent, transport, fake } = await makeAgent(messages);

  await agent.start();
  await transport.pump();
  await agent.stop();

  assert.equal(transport.sent.length, 2);
  assert.equal(agent.turns.length, 2);
  // !status 走运维通道，不调用模型
  assert.equal(fake.requests.length, 1);
});

test('能力分级：主人私聊 L2，! 前缀 L3', async () => {
  const messages = await loadFixture('private.json');
  const { agent, transport } = await makeAgent(messages);

  await agent.start();
  await transport.pump();
  await agent.stop();

  assert.equal(agent.turns[0]?.capability, 'L2');
  assert.equal(agent.turns[1]?.capability, 'L3');
});

test('峰价群聊：只认 @/她，普通说话不接', async () => {
  const messages = await loadFixture('group.json');
  const { agent, transport, fake } = await makeAgent(messages, { groupReplyOnMention: false });

  await agent.start();
  await transport.pump();
  await agent.stop();

  assert.equal(agent.turns.length, 0);
  assert.equal(transport.sent.length, 0);
  assert.equal(fake.requests.length, 0);
  assert.equal(agent.ignored.length, 2);
});

test('群聊：只有 @ 她的那条回，主人普通说话也沉默', async () => {
  const messages = await loadFixture('group.json');
  const { agent, transport } = await makeAgent(messages, { groupReplyOnMention: true });

  await agent.start();
  await transport.pump();
  await agent.stop();

  assert.equal(agent.turns.length, 1);
  assert.equal(agent.turns[0]?.capability, 'L0');
  assert.equal(agent.ignored.length, 1);
});

test('预算耗尽后普通对话沉默，但 L3 命令仍放行', async () => {
  const messages = await loadFixture('private.json');
  const { agent, transport, fake } = await makeAgent(messages, { dailyCostCny: 0 });

  await agent.start();
  await transport.pump();
  await agent.stop();

  assert.equal(agent.turns.length, 1);
  assert.equal(agent.turns[0]?.capability, 'L3');
  // L3 指令由运维通道直接回复，不调用模型
  assert.equal(fake.requests.length, 0);
  assert.equal(agent.ignored.length, 1);
  assert.equal(agent.ignored[0]?.decision.reason, 'budget-exhausted');
});

test('上下文会带上高权重记忆', async () => {
  const memory: MemoryRecord = {
    v: 1,
    id: 'mem_owner',
    text: '主人叫阿明',
    kind: 'fact',
    tags: ['owner', 'private', 'chat:p_1'],
    weight: 0.95,
    source: 'seed',
    status: 'active',
    createdAt: '2026-11-05T07:43:25.700Z',
    updatedAt: '2026-11-05T07:43:25.700Z',
  };
  const inbound: Message = {
    v: 1,
    id: 'm_seed',
    channel: 'mock',
    chatType: 'private',
    chatId: 'p_1',
    senderId: owner,
    text: '你还记得我是谁吗',
    mentions: [],
    at: PEAK,
  };
  const { agent, transport, fake, storage } = await makeAgent([inbound]);
  await storage.append(memory);

  await agent.start();
  await transport.pump();
  await agent.stop();

  const system = (fake.requests[0]?.messages ?? [])
    .filter((message) => message.role === 'system')
    .map((message) => message.content)
    .join('\n');
  assert.ok(system.includes('主人叫阿明'));
});

test('主人私聊会写回一条 episode 记忆', async () => {
  const inbound: Message = {
    v: 1,
    id: 'm_mem',
    channel: 'mock',
    chatType: 'private',
    chatId: 'p_mem',
    senderId: owner,
    text: '今天有点累',
    mentions: [],
    at: PEAK,
  };
  const { agent, transport, storage } = await makeAgent([inbound]);
  await agent.start();
  await transport.pump();
  await agent.stop();

  const episodes = await storage.query({ kind: 'episode', limit: 10 });
  assert.ok(episodes.some((r) => r.text.includes('累')));
});


test('主人私聊的偏好会写回 preference 记忆', async () => {
  const inbound: Message = {
    v: 1,
    id: 'm_pref',
    channel: 'mock',
    chatType: 'private',
    chatId: 'p_pref',
    senderId: owner,
    text: '我喜欢喝美式',
    mentions: [],
    at: PEAK,
  };
  const { agent, transport, storage } = await makeAgent([inbound]);
  await agent.start();
  await transport.pump();
  await agent.stop();

  const prefs = await storage.query({ kind: 'preference', limit: 10 });
  assert.ok(prefs.some((r) => r.text.includes('美式') && r.weight === 0.7));
});


test('图片消息会把识图结果带进模型上下文', async () => {
  const inbound: Message = {
    v: 1,
    id: 'm_img',
    channel: 'mock',
    chatType: 'private',
    chatId: 'p_img',
    senderId: owner,
    text: '',
    mentions: [],
    images: [{ url: 'https://example.com/a.jpg' }],
    at: PEAK,
  };
  const vision: VisionPort = { describe: async () => '一张电路图，标着 3.3V' };
  const { agent, transport, fake, storage } = await makeAgent([inbound], { vision });
  await agent.start();
  await transport.pump();
  await agent.stop();

  const request = fake.requests.at(-1);
  const user = request?.messages.find((message) => message.role === 'user');
  assert.ok(user?.content.includes('一张电路图'));

  const episodes = await storage.query({ kind: 'episode', limit: 10 });
  assert.ok(episodes.some((record) => record.text.includes('一张电路图')));
});


test('!do 会走自主执行器并记录 token', async () => {
  const inbound: Message = {
    v: 1,
    id: 'm_do',
    channel: 'mock',
    chatType: 'private',
    chatId: 'p_do',
    senderId: owner,
    text: '!do 检查一下 git 状态',
    mentions: [],
    at: PEAK,
  };
  let seen = '';
  const autonomy = async (task: string): Promise<AutonomyResult> => {
    seen = task;
    return {
      text: '看过了，干净。',
      steps: 2,
      usage: { promptTokens: 100, completionTokens: 20, costCny: 0.001 },
    };
  };
  const { agent, transport, fake } = await makeAgent([inbound], { autonomy });
  await agent.start();
  await transport.pump();
  await agent.stop();

  assert.equal(seen, '检查一下 git 状态');
  assert.equal(transport.sent.length, 2);
  assert.ok(transport.sent[1]?.text.includes('干净'));
  assert.equal(agent.turns[0]?.usage.costCny, 0.001);
  assert.equal(fake.requests.length, 0);
});


test('群里别人发 ! 指令会被忽略', async () => {
  const inbound: Message = {
    v: 1,
    id: 'g_cmd',
    channel: 'mock',
    chatType: 'group',
    chatId: '1000000003',
    senderId: '111111',
    text: '!status',
    mentions: [],
    at: PEAK,
  };
  const { agent, transport, fake } = await makeAgent([inbound]);
  await agent.start();
  await transport.pump();
  await agent.stop();

  assert.equal(transport.sent.length, 0);
  assert.equal(fake.requests.length, 0);
  assert.equal(agent.ignored[0]?.decision.reason, 'command-not-owner');
});


test('主人在群里发 !status 会走运维通道', async () => {
  const inbound: Message = {
    v: 1,
    id: 'g_ops',
    channel: 'mock',
    chatType: 'group',
    chatId: '1000000003',
    senderId: owner,
    text: '!status',
    mentions: [],
    at: PEAK,
  };
  const ops = new OpsHandler({ exec: async () => ({ stdout: 'active', stderr: '' }) });
  const { agent, transport, fake } = await makeAgent([inbound], { ops });
  await agent.start();
  await transport.pump();
  await agent.stop();

  assert.equal(transport.sent.length, 1);
  assert.ok(transport.sent[0]?.text.includes('服务状态'));
  assert.equal(fake.requests.length, 0);
});

test('群里别人发 !search 会被忽略', async () => {
  const inbound: Message = {
    v: 1,
    id: 'g_search_cmd',
    channel: 'mock',
    chatType: 'group',
    chatId: '1000000003',
    senderId: '111111',
    text: '!search 今天天气',
    mentions: [],
    at: PEAK,
  };
  let called = 0;
  const ops = new OpsHandler({
    exec: async () => ({ stdout: '', stderr: '' }),
    search: {
      search: async () => {
        called += 1;
        return [{ title: '天气', url: 'https://weather.example/', snippet: '晴' }];
      },
    },
  });
  const { agent, transport, fake } = await makeAgent([inbound], { ops });
  await agent.start();
  await transport.pump();
  await agent.stop();

  assert.equal(called, 0);
  assert.equal(transport.sent.length, 0);
  assert.equal(fake.requests.length, 0);
  assert.equal(agent.ignored[0]?.decision.reason, 'command-not-owner');
});

test('主人的 !search 会走运维通道返回结果', async () => {
  const inbound: Message = {
    v: 1,
    id: 'g_search_owner',
    channel: 'mock',
    chatType: 'group',
    chatId: '1000000003',
    senderId: owner,
    text: '!search 今天天气',
    mentions: [],
    at: PEAK,
  };
  const ops = new OpsHandler({
    exec: async () => ({ stdout: '', stderr: '' }),
    search: {
      search: async () => [{ title: '天气', url: 'https://weather.example/', snippet: '晴' }],
    },
  });
  const { agent, transport } = await makeAgent([inbound], { ops });
  await agent.start();
  await transport.pump();
  await agent.stop();

  assert.equal(transport.sent.length, 1);
  assert.ok(transport.sent[0]?.text.includes('https://weather.example/'));
});

test('重复的原话不会重复写入记忆', async () => {
  const first: Message = {
    v: 1,
    id: 'm_dup1',
    channel: 'mock',
    chatType: 'private',
    chatId: 'p_dup',
    senderId: owner,
    text: '今天有点累',
    mentions: [],
    at: PEAK,
  };
  const second: Message = { ...first, id: 'm_dup2' };
  const { agent, transport, storage } = await makeAgent([first, second]);
  await agent.start();
  await transport.pump();
  await agent.stop();

  const records = await storage.query({ limit: 10 });
  assert.equal(records.filter((record) => record.text === '今天有点累').length, 1);
});


test('主人发B站链接会把视频资料带进上下文', async () => {
  const inbound: Message = {
    v: 1,
    id: 'm_bili',
    channel: 'mock',
    chatType: 'private',
    chatId: 'p_bili',
    senderId: owner,
    text: '看看这个 BV1GJ411x7h7',
    mentions: [],
    at: PEAK,
  };
  const bilibili = {
    describe: async () => '[B站视频资料] 测试标题\n字幕节选：这是字幕',
  } as unknown as BilibiliReader;
  const { agent, transport, fake } = await makeAgent([inbound], { bilibili });
  await agent.start();
  await transport.pump();
  await agent.stop();

  const text = (fake.requests[0]?.messages ?? []).map((message) => message.content).join('\n');
  assert.ok(text.includes('测试标题'));
  assert.ok(text.includes('这是字幕'));
});


test('群里被 @ 的图，即使兴趣分低也会识图', async () => {
  const inbound: Message = {
    v: 1,
    id: 'g_img',
    channel: 'mock',
    chatType: 'group',
    chatId: '1000000003',
    senderId: '111111',
    text: '',
    mentions: ['1000000002'],
    images: [{ url: 'https://example.com/a.png' }],
    at: PEAK,
  };
  let seen = 0;
  const stickers = {
    consider: async () => ({ skipped: true, description: '', reason: 'interest' }),
    pickReply: async () => null,
    pickRandom: async () => null,
    stats: async () => ({ count: 0, tags: [], avgScore: 0 }),
  } as unknown as StickerPipeline;
  const { agent, transport } = await makeAgent([inbound], {
    stickers,
    vision: {
      describe: async () => {
        seen += 1;
        return '一只戴墨镜的猫';
      },
    },
  });
  await agent.start();
  await transport.pump();
  await agent.stop();

  assert.equal(seen, 1);
  assert.equal(transport.sent.length, 1);
});


test('语音消息会转成文字带进上下文', async () => {
  const inbound: Message = {
    v: 1,
    id: 'm_voice',
    channel: 'mock',
    chatType: 'private',
    chatId: 'p_voice',
    senderId: owner,
    text: '',
    mentions: [],
    voices: [{ url: 'https://example.com/a.silk' }],
    at: PEAK,
  };
  const asr = { transcribe: async () => '今天好累' } as unknown as LocalAsr;
  const { agent, transport, fake } = await makeAgent([inbound], { asr });
  await agent.start();
  await transport.pump();
  await agent.stop();

  const text = (fake.requests[0]?.messages ?? []).map((message) => message.content).join('\n');
  assert.ok(text.includes('[语音内容] 今天好累'));
  assert.equal(transport.sent.length, 1);
});

test('群聊：没被她回过的消息也在上下文里', async () => {
  // 18:00 峰价：没被叫的消息会被忽略，但还是要记进「刚说过什么」
  const messages: Message[] = [
    {
      v: 1,
      id: 'g1',
      channel: 'mock',
      chatType: 'group',
      chatId: '1000000003',
      senderId: '111111',
      senderName: '名乃',
      text: '今天好热',
      mentions: [],
      at: PEAK,
    },
    {
      v: 1,
      id: 'g2',
      channel: 'mock',
      chatType: 'group',
      chatId: '1000000003',
      senderId: owner,
      senderName: '群友',
      text: '她你觉得呢',
      mentions: [],
      at: PEAK,
    },
  ];
  const { agent, transport, fake } = await makeAgent(messages);

  await agent.start();
  await transport.pump();
  await agent.stop();

  assert.equal(agent.turns.length, 1);
  const prompt = fake.requests[0]?.messages.map((m) => m.content).join('\n') ?? '';
  assert.ok(prompt.includes('名乃：今天好热'), prompt);
  assert.ok(!prompt.includes('她你觉得呢\n'), '当前这句不该在记录里重复');
});

test('重启之后还接得上：短期记录落盘再读回', async () => {
  const recentDir = await mkdtemp(join(tmpdir(), 'tidepool-recent-'));
  const groupBase = {
    v: 1 as const,
    channel: 'mock' as const,
    chatType: 'group' as const,
    chatId: '1000000003',
  };

  const first = await makeAgent(
    [
      {
        ...groupBase,
        id: 'r1',
        senderId: '111111',
        senderName: '名乃',
        text: '今天好热',
        mentions: [],
        at: PEAK,
      },
    ],
    { recentDir },
  );
  await first.agent.start();
  await first.transport.pump();
  await first.agent.stop();

  // 第二个进程 = 重启：内存清空，只剩磁盘上的记录
  const second = await makeAgent(
    [
      {
        ...groupBase,
        id: 'r2',
        senderId: owner,
        senderName: '群友',
        text: '她你觉得呢',
        mentions: [],
        at: PEAK,
      },
    ],
    { recentDir },
  );
  await second.agent.start();
  await second.transport.pump();
  await second.agent.stop();

  const prompt = second.fake.requests[0]?.messages.map((m) => m.content).join('\n') ?? '';
  assert.ok(prompt.includes('名乃：今天好热'), prompt);
});

test('同一条消息重复投递只回一次', async () => {
  const duplicated: Message = {
    v: 1,
    id: 'dup-1',
    channel: 'mock',
    chatType: 'group',
    chatId: '1000000003',
    senderId: owner,
    senderName: '群友',
    text: '她在吗',
    mentions: [],
    at: PEAK,
  };
  const { agent, transport, fake } = await makeAgent([duplicated, duplicated]);

  await agent.start();
  await transport.pump();
  await agent.stop();

  assert.equal(fake.requests.length, 1);
  assert.equal(transport.sent.length, 1);
});

test('额度用完会私聊提醒一次，不重复刷屏', async () => {
  const base = {
    v: 1 as const,
    channel: 'mock' as const,
    chatType: 'private' as const,
    chatId: owner,
    senderId: owner,
    mentions: [] as string[],
    at: PEAK,
  };
  const { agent, transport } = await makeAgent(
    [
      { ...base, id: 'b1', text: '在吗' },
      { ...base, id: 'b2', text: '在吗在吗' },
    ],
    { dailyCostCny: 0 },
  );

  await agent.start();
  await transport.pump();
  await agent.stop();

  assert.equal(transport.sent.length, 1);
  assert.equal(transport.sent[0]?.chatType, 'private');
  assert.equal(transport.sent[0]?.chatId, owner);
  assert.ok((CANNED.budget ?? []).includes(transport.sent[0]?.text ?? ''), transport.sent[0]?.text);
});

test('太短的寒暄不写进记忆，正常的话照写', async () => {
  const base = {
    v: 1 as const,
    channel: 'mock' as const,
    chatType: 'private' as const,
    chatId: owner,
    senderId: owner,
    mentions: [] as string[],
    at: PEAK,
  };
  const { agent, transport, storage } = await makeAgent([
    { ...base, id: 'm1', text: '嗯' },
    { ...base, id: 'm2', text: '我想养一只猫' },
  ]);

  await agent.start();
  await transport.pump();
  await agent.stop();

  const memories = await storage.query({ limit: 10, minWeight: 0 });
  assert.equal(memories.length, 1);
  assert.match(memories[0]?.text ?? '', /养一只猫/);
});

function promptWith(fake: FakeModel, marker: string): string {
  const request = fake.requests.find((item) => item.messages.some((message) => message.content.includes(marker)));
  return (request?.messages ?? []).map((message) => message.content).join('\n');
}

function groupMention(): Message {
  return {
    v: 1,
    id: 'g-mode-1',
    channel: 'mock',
    chatType: 'group',
    chatId: '1000000003',
    senderId: '111',
    senderName: '名乃',
    text: '今天好热',
    mentions: [botId],
    at: PEAK,
  };
}

function ownerPrivate(text: string, id: string): Message {
  return {
    v: 1,
    id,
    channel: 'mock',
    chatType: 'private',
    chatId: owner,
    senderId: owner,
    text,
    mentions: [],
    at: PEAK,
  };
}

test('聊天模式：私聊能看到群里刚发生的事', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-mode-'));
  const modePath = join(dir, 'memory-mode.json');
  await writeMemoryMode(modePath, 'chat');
  const { agent, transport, fake } = await makeAgent([groupMention(), ownerPrivate('你在干嘛', 'p-mode-1')], {
    memoryModePath: modePath,
    recentDir: join(dir, 'recent'),
  });

  await agent.start();
  await transport.pump();
  await agent.stop();

  assert.match(promptWith(fake, '私聊提示'), /群·名乃/);
});

test('安全模式：私聊不带群里的短期记录', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-mode-'));
  const modePath = join(dir, 'memory-mode.json');
  await writeMemoryMode(modePath, 'safe');
  const { agent, transport, fake } = await makeAgent([groupMention(), ownerPrivate('你在干嘛', 'p-mode-2')], {
    memoryModePath: modePath,
    recentDir: join(dir, 'recent'),
  });

  await agent.start();
  await transport.pump();
  await agent.stop();

  assert.doesNotMatch(promptWith(fake, '私聊提示'), /群·名乃/);
});

test('聊天模式：群里也能看到主人私聊的近期内容', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-mode-'));
  const modePath = join(dir, 'memory-mode.json');
  await writeMemoryMode(modePath, 'chat');
  const { agent, transport, fake } = await makeAgent([ownerPrivate('我今晚想吃火锅', 'p-mode-3'), groupMention()], {
    memoryModePath: modePath,
    recentDir: join(dir, 'recent'),
  });

  await agent.start();
  await transport.pump();
  await agent.stop();

  const prompt = promptWith(fake, '群聊提示');
  assert.match(prompt, /私·主人/);
  assert.match(prompt, /我今晚想吃火锅/);
});

test('安全模式：群里看不到私聊内容', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-mode-'));
  const modePath = join(dir, 'memory-mode.json');
  await writeMemoryMode(modePath, 'safe');
  const { agent, transport, fake } = await makeAgent([ownerPrivate('我今晚想吃火锅', 'p-mode-4'), groupMention()], {
    memoryModePath: modePath,
    recentDir: join(dir, 'recent'),
  });

  await agent.start();
  await transport.pump();
  await agent.stop();

  assert.doesNotMatch(promptWith(fake, '群聊提示'), /我今晚想吃火锅/);
});

const NIGHT = '2026-11-30T19:00:00.000Z'; // 北京时间 03:00，沉默时段

test('沉默时段：默认不接群聊', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-quiet-'));
  const { agent, transport } = await makeAgent([groupMention()], {
    schedule: DEFAULT_SCHEDULE,
    quietChatPath: join(dir, 'quiet-chat.json'),
    now: NIGHT,
  });

  await agent.start();
  await transport.pump();
  await agent.stop();

  assert.equal(agent.turns.length, 0);
  assert.equal(transport.sent.length, 0);
});

test('沉默时段：主人打开开关后，群里被 @ 照常回', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-quiet-'));
  const quietChatPath = join(dir, 'quiet-chat.json');
  await writeQuietChat(quietChatPath, true);
  const { agent, transport } = await makeAgent([groupMention()], {
    schedule: DEFAULT_SCHEDULE,
    quietChatPath,
    now: NIGHT,
  });

  await agent.start();
  await transport.pump();
  await agent.stop();

  assert.equal(agent.turns.length, 1);
  assert.equal(agent.turns[0]?.input.chatType, 'group');
});

test('上班档：被名字叫出来之后，同一个话题还能接着聊', async () => {
  const followUp: Message = { ...groupMention(), id: 'g-follow-1', mentions: [], text: '今天好热' };
  const { agent, transport } = await makeAgent([groupMention(), followUp], {
    schedule: DEFAULT_SCHEDULE, // 10:00 落在 work_am（defer）
    followUpProbability: 1,
  });

  await agent.start();
  await transport.pump();
  await agent.stop();

  // 第一条被 @ 回，第二条没 @ 但还在话题窗口里，也要接
  assert.equal(agent.turns.length, 2);
  assert.equal(agent.turns[1]?.input.text, '今天好热');
});

test('主人私聊当助手用：提示词切成助手应答，不再要求一两句', async () => {
  const { agent, transport, fake } = await makeAgent([ownerPrivate('帮我写个 systemd 服务，解释每一步', 'p-assist-1')]);
  await agent.start();
  await transport.pump();
  await agent.stop();

  assert.equal(agent.turns.length, 1);
  const prompt = fake.requests[0]?.messages.map((message) => message.content).join('\n') ?? '';
  assert.match(prompt, /助手应答/);
  assert.doesNotMatch(prompt, /一两句为主/);
});

test('找张图：文字回复之后再发一张图', async () => {
  const imageSearch = {
    search: async () => [{ url: 'https://img.example/darknet.jpg', title: 'Darknet-53 结构图' }],
  };
  const { agent, transport, fake } = await makeAgent([ownerPrivate('找一张 Darknet-53 的结构图', 'p-img-1')], {
    imageSearch,
  });
  await agent.start();
  await transport.pump();
  await agent.stop();

  assert.equal(agent.turns.length, 1);
  const prompt = fake.requests[0]?.messages.map((message) => message.content).join('\n') ?? '';
  assert.match(prompt, /发图说明：已经找到一张图/);
  assert.ok(transport.sent.some((message) => message.images?.[0]?.url === 'https://img.example/darknet.jpg'));
});

test('找张图：搜不到就不发图，并说明没找到', async () => {
  const imageSearch = { search: async () => [] };
  const { agent, transport, fake } = await makeAgent([ownerPrivate('来张 YOLO 检测效果图', 'p-img-2')], {
    imageSearch,
  });
  await agent.start();
  await transport.pump();
  await agent.stop();

  assert.equal(agent.turns.length, 1);
  const prompt = fake.requests[0]?.messages.map((message) => message.content).join('\n') ?? '';
  assert.match(prompt, /没找到可用的图/);
  assert.ok(transport.sent.every((message) => (message.images ?? []).length === 0));
});
