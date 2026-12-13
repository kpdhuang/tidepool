import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deliverReply } from '../src/app/deliver.js';
import type { Message } from '../src/core/types.js';
import type { OutgoingMessage } from '../src/core/types.js';
import type { TransportPort } from '../src/ports/transport.js';
import type { StickerPipeline } from '../src/stickers/pipeline.js';
import type { SpeakerService } from '../src/adapters/speaker/piper.js';
import type { SendFlags } from '../src/app/send-governor.js';

const owner = '1000000001';
const identity = { ownerIds: [owner] };

function message(partial: Partial<Message> = {}): Message {
  return {
    v: 1,
    id: 'm',
    channel: 'mock',
    chatType: 'private',
    chatId: owner,
    senderId: owner,
    text: '',
    mentions: [],
    at: '2026-12-01T00:00:00.000Z',
    ...partial,
  };
}

function transport(sent: OutgoingMessage[]): TransportPort {
  return {
    name: 'mock',
    start: async () => undefined,
    stop: async () => undefined,
    onMessage: () => () => undefined,
    send: async (m) => {
      sent.push(m);
    },
  };
}

test('不拟人时一条发完，并回调 onSent', async () => {
  const sent: OutgoingMessage[] = [];
  const recorded: string[] = [];
  await deliverReply(
    { transport: transport(sent), identity, onSent: (t) => recorded.push(t) },
    message(),
    '在呢',
    '',
  );
  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.text, '在呢');
  assert.deepEqual(recorded, ['在呢']);
});

test('拟人模式按句拆段发送', async () => {
  const sent: OutgoingMessage[] = [];
  await deliverReply(
    { transport: transport(sent), identity, humanize: true },
    message(),
    '在呢。干嘛呀？',
    '',
  );
  assert.equal(sent.length, 2);
});

test('主人私聊才起语音，群里不念', async () => {
  const spoken: string[] = [];
  const speaker = { speak: async (t: string) => void spoken.push(t) } as unknown as SpeakerService;

  await deliverReply(
    { transport: transport([]), identity, speaker },
    message(),
    '你好',
    '',
  );
  await deliverReply(
    { transport: transport([]), identity, speaker },
    message({ chatType: 'group', chatId: 'g', senderId: '111' }),
    '你好',
    '',
  );
  assert.deepEqual(spoken, ['你好']);
});

test('有图片描述时补一张表情包', async () => {
  const sent: OutgoingMessage[] = [];
  const stickers = {
    pickReply: async () => ({ url: 'https://x/a.png' }),
  } as unknown as StickerPipeline;
  await deliverReply({ transport: transport(sent), identity, stickers }, message(), '可爱', '一只猫');
  assert.equal(sent.length, 2);
  assert.equal(sent[1]?.text, '');
  assert.ok(sent[1]?.images?.[0]?.url);
});

test('分段和表情算同一条回复的 burst，不触发会话冷却', async () => {
  const sent: OutgoingMessage[] = [];
  const calls: Array<{ text: string; flags: SendFlags }> = [];
  const stickers = {
    pickReply: async () => ({ url: 'https://x/a.png' }),
  } as unknown as StickerPipeline;
  const governor = {
    gate: async (_type: 'private' | 'group', _id: string, text: string, flags: SendFlags = {}) => {
      calls.push({ text, flags });
      return true;
    },
    record: async () => undefined,
  };
  await deliverReply(
    { transport: transport(sent), identity, humanize: true, stickers, governor },
    message(),
    '在呢。干嘛呀？',
    '一只猫',
  );
  assert.equal(sent.length, 3);
  assert.equal(calls.length, 3);
  assert.equal(calls[0]?.flags.burst, undefined);
  assert.equal(calls[1]?.flags.burst, true);
  assert.equal(calls[2]?.flags.burst, true);
  assert.equal(calls[2]?.flags.hasImage, true);
});

test('等待首条延迟时被新消息打断：不发送', async () => {
  const sent: OutgoingMessage[] = [];
  const delivered = await deliverReply(
    {
      transport: transport(sent),
      identity,
      humanize: true,
      initialDelayMs: 5_000,
      shouldAbort: () => true,
    },
    message(),
    '嗯',
    '',
  );
  assert.equal(delivered, false);
  assert.equal(sent.length, 0);
});

test('分段投递中被新消息打断：只发第一段', async () => {
  const sent: OutgoingMessage[] = [];
  let sends = 0;
  const deps = {
    transport: {
      name: 'mock',
      start: async () => undefined,
      stop: async () => undefined,
      onMessage: () => () => undefined,
      send: async (m: OutgoingMessage) => {
        sends += 1;
        sent.push(m);
      },
    } as TransportPort,
    identity,
    humanize: true,
    segmentGapMs: [1, 2] as [number, number],
    shouldAbort: () => sends >= 1,
  };
  await deliverReply(deps, message(), '第一句话。第二句话。第三句话。第四句话。', '');
  assert.equal(sent.length, 1);
});

test('拟人投递：打字期间亮「正在输入」，最后取消', async () => {
  const sent: OutgoingMessage[] = [];
  const typing: boolean[] = [];
  await deliverReply(
    {
      transport: transport(sent),
      identity,
      humanize: true,
      segmentGapMs: [1_200, 1_200],
      typing: (on) => typing.push(on),
    },
    message(),
    '第一句话。第二句话。',
    '',
  );
  assert.equal(sent.length, 2, '两段都该发出去');
  assert.ok(typing.includes(true), '应该亮过输入状态');
  assert.equal(typing.at(-1), false, '关闭输入状态必须落在发送之后');
});

test('私聊整段一条发出去：不拆句、不截断', async () => {
  const sent: OutgoingMessage[] = [];
  const long = '第一句说的是这个事。'.repeat(20);
  await deliverReply(
    { transport: transport(sent), identity, humanize: true, singleMessage: true },
    message(),
    long,
    '',
  );
  assert.equal(sent.length, 1);
  assert.equal(sent[0]?.text, long);
});

test('长回复不截断：拆成更多短句，但内容要完整发完', async () => {
  const sent: OutgoingMessage[] = [];
  const long = '第一句话说清楚。第二句补充细节。第三句给个例子。第四句收个尾。这是最后一句。';
  await deliverReply(
    { transport: transport(sent), identity, humanize: true, allowLongReply: true },
    message(),
    long,
    '',
  );
  const joined = sent.map((m) => m.text).join('');
  assert.ok(sent.length >= 4);
  assert.ok(joined.includes('这是最后一句'));
  assert.ok(joined.includes('第一句话说清楚'));
});

test('助手回答：按句拆条但保留列表格式', async () => {
  const sent: OutgoingMessage[] = [];
  await deliverReply(
    { transport: transport(sent), identity, humanize: true, allowLongReply: true, rawFormat: true },
    message(),
    '结论：可以。\n1. 先装依赖。\n2. 再跑脚本。',
    '',
  );
  const joined = sent.map((m) => m.text).join('\n');
  assert.ok(sent.length >= 3);
  assert.ok(joined.includes('1. 先装依赖'));
  assert.ok(joined.includes('2. 再跑脚本'));
});
