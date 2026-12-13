import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { FakeModel } from '../src/adapters/model-fake.js';
import { FixedClock } from '../src/adapters/clock-fixed.js';
import { JsonStorage } from '../src/adapters/storage-json.js';
import { Agent } from '../src/app/agent.js';
import { ModelRegistry } from '../src/app/model-registry.js';
import { PolicyEngine } from '../src/policy/engine.js';
import { DEFAULT_POLICY_CONFIG } from '../src/policy/types.js';
import type { Message, OutgoingMessage } from '../src/core/types.js';
import type { MessageHandler, TransportPort } from '../src/ports/transport.js';
import type { ModelPort } from '../src/ports/model.js';

const owner = '1000000001';
const botId = '1000000002';
// 2026-12-01T02:00Z = 北京时间 10:00，上班档但主人私聊照常回
const PEAK = '2026-12-01T02:00:00.000Z';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function ownerMessage(text: string, id: string): Message {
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

interface Harness {
  agent: Agent;
  sent: OutgoingMessage[];
  deliver: (message: Message) => void;
}

async function makeHarness(options: { slowModelMs?: number } = {}): Promise<Harness> {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-interrupt-'));
  const sent: OutgoingMessage[] = [];
  let handler: MessageHandler | undefined;
  const transport: TransportPort = {
    name: 'mock',
    start: async () => undefined,
    stop: async () => undefined,
    onMessage: (next) => {
      handler = next;
      return () => undefined;
    },
    send: async (message) => {
      sent.push(message);
    },
  };
  const fake = new FakeModel();
  const delayMs = options.slowModelMs ?? 0;
  const model: ModelPort =
    delayMs > 0
      ? {
          name: 'slow-fake',
          complete: async (input) => {
            await sleep(delayMs);
            return fake.complete(input);
          },
        }
      : fake;
  const models = new ModelRegistry({ local: model, fast: model, strong: model }, model);
  const clock = new FixedClock(new Date(PEAK));
  const policy = new PolicyEngine(
    { ...DEFAULT_POLICY_CONFIG, botId, aliases: ['她'], groupReplyOnMention: true },
    { clock, random: () => 0.99 },
  );
  const agent = new Agent({
    transport,
    models,
    storage: new JsonStorage(join(dir, 'memory.json')),
    clock,
    identity: { ownerIds: [owner] },
    policy,
    humanize: true,
    botId,
    aliases: ['她'],
    memoryModePath: join(dir, 'memory-mode.json'),
  });
  await agent.start();
  return {
    agent,
    sent,
    deliver: (message) => {
      handler?.(message);
    },
  };
}

test('正在投递时来新消息：旧回复被打断，只回新的', async () => {
  const { agent, sent, deliver } = await makeHarness();

  deliver(ownerMessage('我跟你说个事。今天下午那个会我迟到了。因为路上堵车堵了很久。', 'm1'));
  await sleep(400); // 第一条还在「看手机」的首条延迟里
  deliver(ownerMessage('算了先不说了', 'm2'));

  await sleep(8_000);
  await agent.stop();

  const superseded = agent.ignored.filter((item) => item.decision.reason === 'superseded');
  assert.equal(superseded.length, 1, '第一条应该被标记 superseded');
  assert.equal(sent.length, 1, '只该发出第二条的回复');
});

test('没在投递时连续两条：都要回，不能互相顶掉', async () => {
  const { agent, sent, deliver } = await makeHarness({ slowModelMs: 800 });

  deliver(ownerMessage('第一句话。', 'm1'));
  await sleep(100); // 第一条还在模型调用里，还没开始投递
  deliver(ownerMessage('第二句话。', 'm2'));

  await sleep(10_000);
  await agent.stop();

  const superseded = agent.ignored.filter((item) => item.decision.reason === 'superseded');
  assert.equal(superseded.length, 0, '排队中的消息不该互相打断');
  assert.equal(sent.length, 2, '两条都该有回复');
});
