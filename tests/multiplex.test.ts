import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MultiplexTransport } from '../src/adapters/transport-multiplex.js';
import { buildTransports } from '../src/adapters/transport-factory.js';
import type { Message, OutgoingMessage } from '../src/core/types.js';
import type { MessageHandler, TransportPort } from '../src/ports/transport.js';

function fake(channel: 'qq' | 'telegram', sent: OutgoingMessage[]): TransportPort {
  let handler: MessageHandler | undefined;
  return {
    name: channel,
    channel,
    start: async () => undefined,
    stop: async () => undefined,
    send: async (message) => {
      sent.push(message);
    },
    onMessage: (next) => {
      handler = next;
      return () => undefined;
    },
    // 测试用：手动塞一条消息
    ...({ emit: (message: Message) => handler?.(message) } as object),
  } as TransportPort;
}

function message(channel: 'qq' | 'telegram'): Message {
  return {
    v: 1,
    id: 'm1',
    channel,
    chatType: 'private',
    chatId: '1',
    senderId: '1',
    text: 'hi',
    mentions: [],
    at: '2026-12-01T00:00:00.000Z',
  };
}

test('出站按 channel 路由回原平台', async () => {
  const qqSent: OutgoingMessage[] = [];
  const tgSent: OutgoingMessage[] = [];
  const transport = new MultiplexTransport([fake('qq', qqSent), fake('telegram', tgSent)]);

  await transport.send({ channel: 'telegram', chatType: 'private', chatId: '9', text: 'hi' });
  await transport.send({ channel: 'qq', chatType: 'private', chatId: '8', text: 'yo' });

  assert.equal(tgSent.length, 1);
  assert.equal(qqSent.length, 1);
});

test('入站标记来源通道', async () => {
  const qqSent: OutgoingMessage[] = [];
  const tgSent: OutgoingMessage[] = [];
  const transport = new MultiplexTransport([fake('qq', qqSent), fake('telegram', tgSent)]);
  const seen: string[] = [];
  transport.onMessage((m) => {
    seen.push(m.channel);
  });

  // 直接用底层 fake 的 emit 模拟各平台来消息
  const underlying = (transport as unknown as { transports: Array<TransportPort & { emit?: (m: Message) => void }> }).transports;
  underlying[0]?.emit?.(message('qq'));
  underlying[1]?.emit?.(message('telegram'));

  assert.deepEqual(seen.sort(), ['qq', 'telegram']);
});

test('工厂：Telegram 关着就只有 OneBot，开了就是多通道', () => {
  const single = buildTransports({ onebot: { url: 'ws://127.0.0.1:3001' } });
  assert.equal(single.name, 'onebot');

  const multi = buildTransports({
    onebot: { url: 'ws://127.0.0.1:3001' },
    channels: { telegram: { enabled: true, token: 'x' } },
  });
  assert.equal(multi.name, 'multiplex');

  const off = buildTransports({
    onebot: { url: 'ws://127.0.0.1:3001' },
    channels: { telegram: { enabled: false, token: 'x' } },
  });
  assert.equal(off.name, 'onebot');
});

test('Telegram 实验性提示会打到日志', () => {
  const logs: string[] = [];
  buildTransports({
    onebot: { url: 'ws://127.0.0.1:3001' },
    channels: { telegram: { enabled: true, token: 'x' } },
    log: (line) => logs.push(line),
  });
  assert.ok(logs.some((line) => line.includes('experimental')));
});
