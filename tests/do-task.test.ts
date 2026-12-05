import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runDoTask } from '../src/app/do-task.js';
import type { Message } from '../src/core/types.js';
import type { TransportPort } from '../src/ports/transport.js';

const message: Message = {
  v: 1,
  id: 'do-1',
  channel: 'mock',
  chatType: 'private',
  chatId: '1000000001',
  senderId: '1000000001',
  text: '!do 查天气',
  mentions: [],
  at: '2026-12-04T04:00:00.000Z',
};

function transport(sent: string[]): TransportPort {
  return {
    name: 'mock',
    start: async () => undefined,
    stop: async () => undefined,
    onMessage: () => () => undefined,
    send: async (m) => {
      sent.push(m.text);
    },
  };
}

test('!do 发出去的每一句都回填上下文', async () => {
  const sent: string[] = [];
  const recorded: string[] = [];
  const result = await runDoTask(
    {
      transport: transport(sent),
      clock: { now: () => new Date('2026-12-04T04:00:00.000Z') },
      autonomy: async () => ({
        text: '明天晴',
        steps: 1,
        usage: { promptTokens: 0, completionTokens: 0, costCny: 0 },
      }),
      onSent: (text) => recorded.push(text),
    },
    message,
    '查天气',
  );

  assert.equal(result?.text, '明天晴');
  assert.deepEqual(sent, ['行，我去弄。', '明天晴']);
  assert.deepEqual(recorded, sent);
});

test('!do 用法提示也回填', async () => {
  const sent: string[] = [];
  const recorded: string[] = [];
  const result = await runDoTask(
    { transport: transport(sent), clock: { now: () => new Date() }, onSent: (text) => recorded.push(text) },
    message,
    '',
  );

  assert.equal(result, null);
  assert.deepEqual(recorded, ['用法：!do <任务>']);
});
