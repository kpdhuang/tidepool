import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TelegramTransport } from '../src/adapters/transport-telegram.js';
import type { Message } from '../src/core/types.js';

interface Call {
  url: string;
  body: Record<string, unknown>;
}

/** 极简 Telegram Bot API 假实现：按方法名回不同结果。 */
function makeFetch(answers: Record<string, unknown>, calls: Call[]): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    calls.push({ url, body });
    const method = url.split('/').pop() ?? '';
    return new Response(JSON.stringify({ ok: true, result: answers[method] ?? [] }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
}

const privateUpdate = {
  update_id: 1,
  message: {
    message_id: 10,
    date: 1_796_000_000,
    text: '在吗',
    from: { id: 555, first_name: '小明' },
    chat: { id: 555, type: 'private' },
  },
};

const groupUpdate = {
  update_id: 2,
  message: {
    message_id: 11,
    date: 1_796_000_000,
    text: '@tidepool_bot 出来',
    from: { id: 666, first_name: '阿花' },
    chat: { id: -100123, type: 'group' },
    entities: [{ type: 'mention', offset: 0, length: 13 }],
  },
};

test('私聊消息映射成内部 Message', () => {
  const transport = new TelegramTransport({ token: 't', fetchImpl: makeFetch({}, []) });
  const message = transport.toMessage(privateUpdate.message);
  assert.ok(message);
  assert.equal(message.channel, 'telegram');
  assert.equal(message.chatType, 'private');
  assert.equal(message.chatId, '555');
  assert.equal(message.senderId, '555');
  assert.equal(message.text, '在吗');
  assert.equal(message.id, 'tg-10');
});

test('群里的 @机器人 算 mention，回复她也算', async () => {
  const transport = new TelegramTransport({ token: 't', fetchImpl: makeFetch({ getMe: { id: 999, username: 'tidepool_bot' } }, []) });
  await transport.start();
  await transport.stop();

  const mentioned = transport.toMessage(groupUpdate.message);
  assert.ok(mentioned);
  assert.equal(mentioned.chatType, 'group');
  assert.deepEqual(mentioned.mentions, ['999']);

  const replied = transport.toMessage({
    ...groupUpdate.message,
    reply_to_message: { from: { id: 999 } },
    entities: [],
  });
  assert.ok(replied);
  assert.deepEqual(replied.mentions, ['999']);
});

test('白名单外的会话直接丢掉', () => {
  const transport = new TelegramTransport({ token: 't', allowedChats: ['555'], fetchImpl: makeFetch({}, []) });
  assert.ok(transport.toMessage(privateUpdate.message));
  const stranger = { ...privateUpdate.message, chat: { id: 777, type: 'private' } };
  assert.equal(transport.toMessage(stranger), undefined);
});

test('发送走 sendMessage', async () => {
  const calls: Call[] = [];
  const transport = new TelegramTransport({ token: 't', fetchImpl: makeFetch({}, calls) });
  await transport.send({ channel: 'telegram', chatType: 'private', chatId: '555', text: '收到' });
  assert.equal(calls.length, 1);
  assert.ok(calls[0]?.url.endsWith('/sendMessage'));
  assert.equal(calls[0]?.body['chat_id'], '555');
  assert.equal(calls[0]?.body['text'], '收到');
});

test('轮询把消息交给订阅者', async () => {
  let polls = 0;
  const fetchImpl = (async (input: RequestInfo | URL) => {
    const method = String(input).split('/').pop() ?? '';
    const result =
      method === 'getMe'
        ? { id: 999, username: 'tidepool_bot' }
        : method === 'getUpdates' && ++polls === 1
          ? [privateUpdate]
          : [];
    return new Response(JSON.stringify({ ok: true, result }), { status: 200 });
  }) as typeof fetch;
  const transport = new TelegramTransport({ token: 't', fetchImpl });
  const received: Message[] = [];
  transport.onMessage((message) => {
    received.push(message);
  });
  await transport.start();
  await new Promise((resolve) => setTimeout(resolve, 300));
  await transport.stop();
  assert.equal(received.length, 1);
  assert.equal(received[0]?.channel, 'telegram');
});
