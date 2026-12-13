import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { FixedClock } from '../src/adapters/clock-fixed.js';
import { OpenAIModel } from '../src/adapters/model-openai.js';
import { JsonStorage } from '../src/adapters/storage-json.js';
import { MockTransport } from '../src/adapters/transport-mock.js';
import { Agent } from '../src/app/agent.js';
import { ModelRegistry } from '../src/app/model-registry.js';
import { traceSnapshot } from '../src/telemetry/trace.js';
import type { Message } from '../src/core/types.js';

const makeMessage = (id: string, sender: string): Message => ({
  v: 1, id, channel: 'qq', chatType: 'private', chatId: sender, senderId: sender,
  mentions: [], text: 'private-prompt-sentinel', at: '2026-12-01T02:00:00.000Z',
});

test('QQ trace correlates queued/concurrent replies, redacts payloads and reports blocked messages', async () => {
  const before = traceSnapshot().length;
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-trace-'));
  const transport = new MockTransport([
    makeMessage('private-message-a', '1000000001'),
    makeMessage('private-message-b', '1000000001'),
    makeMessage('private-message-c', '1000000002'),
    makeMessage('private-message-d', '1000000003'),
  ]);
  const model = new OpenAIModel({
    baseUrl: 'https://private-relay.example', apiKey: 'private-key', model: 'private-model',
    fetchImpl: async () => new Response(JSON.stringify({
      choices: [{ message: { content: 'private-reply-sentinel' } }],
      usage: { prompt_tokens: 42, completion_tokens: 6, prompt_tokens_details: { cached_tokens: 7 } },
    })),
  });
  const agent = new Agent({
    transport, models: new ModelRegistry({ fast: model }, model),
    storage: new JsonStorage(join(dir, 'memory.json')),
    clock: new FixedClock(new Date('2026-12-01T02:00:00.000Z')),
    identity: { ownerIds: ['1000000001', '1000000002'] },
    memoryModePath: join(dir, 'memory-mode.json'),
  });
  await agent.start();
  await transport.pump();
  await agent.stop();
  assert.equal(transport.sent.length, 3);
  const records = traceSnapshot().slice(before);
  const received = records.filter(({ event }) => event === 'qq.receive');
  assert.equal(received.length, 4);
  assert.equal(new Set(received.map(({ traceId }) => traceId)).size, 4);
  for (const { traceId } of received) assert.match(traceId ?? '', /^[0-9a-f-]{36}$/u);
  const traces = received.map(({ traceId }) => records.filter((record) => record.traceId === traceId));
  assert.deepEqual(traces[3]?.map(({ event, status }) => [event, status]), [
    ['qq.receive', 'ok'], ['qq.turn', 'start'], ['qq.policy', 'skip'], ['qq.turn', 'ok'],
  ]);
  for (const trace of traces.slice(0, 3)) {
    assert.deepEqual(trace.map(({ event, status }) => [event, status]), [
      ['qq.receive', 'ok'], ['qq.turn', 'start'], ['qq.policy', 'ok'], ['qq.context', 'start'],
      ['qq.context', 'ok'], ['qq.model', 'start'], ['model.usage', 'ok'], ['qq.model', 'ok'],
      ['qq.send', 'start'], ['qq.send', 'ok'], ['qq.turn', 'ok'],
    ]);
    const usage = trace.find(({ event }) => event === 'model.usage');
    assert.equal(usage?.promptTokens, 42);
    assert.equal(usage?.completionTokens, 6);
    assert.equal(usage?.cachedPromptTokens, 7);
    assert.equal(usage?.attempts, 1);
  }
  assert.doesNotMatch(JSON.stringify(records), /1000000001|1000000002|1000000003|private-/u);
});
