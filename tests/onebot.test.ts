import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromOneBotEvent, parseCqAt, replyIdOf, toOneBotAction } from '../src/adapters/onebot/map.js';
import { OneBotTransport, type WebSocketLike } from '../src/adapters/onebot/transport.js';
import type { Message } from '../src/core/types.js';

const privateEvent = {
  post_type: 'message',
  message_type: 'private',
  sub_type: 'friend',
  message_id: 1001,
  user_id: 1000000001,
  self_id: 1000000002,
  raw_message: '你好',
  message: '你好',
  time: 1796000000,
};

const groupEvent = {
  post_type: 'message',
  message_type: 'group',
  message_id: 1002,
  group_id: 1000000003,
  user_id: 111111,
  self_id: 1000000002,
  message: [
    { type: 'at', data: { qq: '1000000002' } },
    { type: 'text', data: { text: ' 在吗' } },
  ],
  time: 1796000000,
};

test('私聊事件映射', () => {
  const message = fromOneBotEvent(privateEvent, { now: () => new Date('2026-12-01T00:00:00.000Z') });
  assert.ok(message);
  assert.equal(message.chatType, 'private');
  assert.equal(message.chatId, '1000000001');
  assert.equal(message.senderId, '1000000001');
  assert.equal(message.text, '你好');
  assert.deepEqual(message.mentions, []);
  assert.equal(message.selfId, '1000000002');
});

test('群聊 segments 解析 @ 与文本', () => {
  const message = fromOneBotEvent(groupEvent, { now: () => new Date('2026-12-01T00:00:00.000Z') });
  assert.ok(message);
  assert.equal(message.chatType, 'group');
  assert.equal(message.chatId, '1000000003');
  assert.equal(message.text, '在吗');
  assert.deepEqual(message.mentions, ['1000000002']);
});

test('群名片进 senderName，没名片就用昵称', () => {
  const withCard = fromOneBotEvent(
    { ...groupEvent, sender: { user_id: 111111, nickname: '名乃酱', card: '名乃' } },
    { now: () => new Date('2026-12-01T00:00:00.000Z') },
  );
  assert.equal(withCard?.senderName, '名乃');
  const nicknameOnly = fromOneBotEvent(
    { ...groupEvent, sender: { user_id: 111111, nickname: '名乃酱' } },
    { now: () => new Date('2026-12-01T00:00:00.000Z') },
  );
  assert.equal(nicknameOnly?.senderName, '名乃酱');
  const noSender = fromOneBotEvent(groupEvent, { now: () => new Date('2026-12-01T00:00:00.000Z') });
  assert.equal(noSender?.senderName, undefined);
});

test('CQ 码字符串解析', () => {
  const parsed = parseCqAt('[CQ:at,qq=1000000002] 你好');
  assert.equal(parsed.text, '你好');
  assert.deepEqual(parsed.mentions, ['1000000002']);
});

test('非消息事件返回 null', () => {
  assert.equal(fromOneBotEvent({ post_type: 'notice' }), null);
  assert.equal(fromOneBotEvent(null), null);
});

test('发送动作', () => {
  assert.equal(toOneBotAction({ chatType: 'private', chatId: '1', text: 'hi' }).action, 'send_private_msg');
  assert.equal(toOneBotAction({ chatType: 'group', chatId: '2', text: 'hi' }).action, 'send_group_msg');
});

class FakeSocket implements WebSocketLike {
  readonly sent: string[] = [];
  closed = false;
  private readonly listeners = new Map<string, ((event: unknown) => void)[]>();

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    this.closed = true;
    this.emit('close', {});
  }

  addEventListener(type: string, listener: (event: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  emit(type: string, event: unknown): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event);
  }
}

test('传输层接收事件并发出动作', async () => {
  const socket = new FakeSocket();
  const transport = new OneBotTransport({
    url: 'ws://127.0.0.1:3001',
    createSocket: () => socket,
    reconnectDelayMs: 0,
    now: () => new Date('2026-12-01T00:00:00.000Z'),
  });

  const received: Message[] = [];
  transport.onMessage((message) => {
    received.push(message);
  });

  await transport.start();
  socket.emit('message', { data: JSON.stringify(privateEvent) });
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(received.length, 1);
  assert.equal(received[0]?.chatId, '1000000001');

  await transport.send({ chatType: 'private', chatId: '1000000001', text: '收到' });
  assert.ok(socket.sent[0]?.includes('send_private_msg'));
  assert.ok(socket.sent[0]?.includes('收到'));

  await transport.stop();
  assert.equal(socket.closed, true);
});

test('带 access_token 时拼到 URL', async () => {
  let seen = '';
  const transport = new OneBotTransport({
    url: 'ws://127.0.0.1:3001',
    accessToken: 'secret',
    createSocket: (url) => {
      seen = url;
      return new FakeSocket();
    },
    reconnectDelayMs: 0,
  });
  await transport.start();
  assert.ok(seen.includes('access_token=secret'));
  await transport.stop();
});

test('解析数组消息里的图片段', () => {
  const message = fromOneBotEvent({
    post_type: 'message',
    message_type: 'private',
    user_id: 1000000001,
    message_id: 2001,
    time: 1700000000,
    message: [{ type: 'image', data: { url: 'https://example.com/a.png', file: 'a.png' } }],
  });
  assert.equal(message?.text, '');
  assert.equal(message?.images?.[0]?.url, 'https://example.com/a.png');
});

test('解析 CQ 码里的图片', () => {
  const message = fromOneBotEvent({
    post_type: 'message',
    message_type: 'private',
    user_id: 1000000001,
    message_id: 2002,
    time: 1700000000,
    message: '看这个 [CQ:image,file=a.png,url=https://example.com/a.png]',
  });
  assert.equal(message?.text, '看这个');
  assert.equal(message?.images?.[0]?.url, 'https://example.com/a.png');
});

test('发送带图片的消息会使用消息段数组', () => {
  const action = toOneBotAction({
    chatType: 'private',
    chatId: '1000000001',
    text: '喏',
    images: [{ url: 'https://example.com/a.png' }],
  });
  assert.ok(Array.isArray(action.params.message));
  const segments = action.params.message as Array<{ type: string; data: { file?: string } }>;
  assert.equal(segments[0]?.type, 'text');
  assert.equal(segments[1]?.type, 'image');
  assert.equal(segments[1]?.data.file, 'https://example.com/a.png');
});

test('语音 segment 会映射到 voices', () => {
  const message = fromOneBotEvent({
    post_type: 'message',
    message_type: 'private',
    user_id: 1,
    message_id: 2,
    time: 1,
    message: [
      { type: 'record', data: { file: 'a.silk', url: 'https://example.com/a.silk' } },
    ],
  });
  assert.ok(message);
  assert.equal(message?.voices?.length, 1);
  assert.equal(message?.voices?.[0]?.url, 'https://example.com/a.silk');
});

test('引用回复的 reply segment 能取到 id，且不进正文', () => {
  const event = {
    ...privateEvent,
    message: [
      { type: 'reply', data: { id: '9001' } },
      { type: 'text', data: { text: '这是啥' } },
    ],
  };
  assert.equal(replyIdOf(event), '9001');
  assert.equal(fromOneBotEvent(event, { now: () => new Date('2026-12-01T00:00:00.000Z') })?.text, '这是啥');
});

test('CQ 码字符串里的 reply 也不进正文', () => {
  const event = { ...privateEvent, message: '[CQ:reply,id=9001]这是啥' };
  assert.equal(replyIdOf(event), '9001');
  assert.equal(fromOneBotEvent(event, { now: () => new Date('2026-12-01T00:00:00.000Z') })?.text, '这是啥');
});

test('传输层用 get_msg 把被引用的那句话补进正文', async () => {
  const socket = new FakeSocket();
  const transport = new OneBotTransport({
    url: 'ws://127.0.0.1:3001',
    createSocket: () => socket,
    reconnectDelayMs: 0,
    requestTimeoutMs: 200,
    now: () => new Date('2026-12-01T00:00:00.000Z'),
  });
  const received: Message[] = [];
  transport.onMessage((message) => {
    received.push(message);
  });

  await transport.start();
  socket.emit('message', {
    data: JSON.stringify({
      ...privateEvent,
      message: [
        { type: 'reply', data: { id: '9001' } },
        { type: 'text', data: { text: '这是啥' } },
      ],
    }),
  });
  const call = socket.sent.find((frame) => frame.includes('get_msg'));
  assert.ok(call, '应该发出 get_msg');
  const echo = (JSON.parse(call) as { echo: string }).echo;

  socket.emit('message', {
    data: JSON.stringify({
      echo,
      status: 'ok',
      retcode: 0,
      data: {
        message: [{ type: 'text', data: { text: '在看伊莫S2实机，就冲那个潮音群岛' } }],
        sender: { card: '鱼鱼' },
      },
    }),
  });
  for (let i = 0; i < 10 && received.length === 0; i += 1) await new Promise((resolve) => setImmediate(resolve));

  assert.equal(received.length, 1);
  assert.equal(received[0]?.text, '这是啥 [引用 鱼鱼：在看伊莫S2实机，就冲那个潮音群岛]');
  await transport.stop();
});

test('get_msg 超时也不挡消息', async () => {
  const socket = new FakeSocket();
  const transport = new OneBotTransport({
    url: 'ws://127.0.0.1:3001',
    createSocket: () => socket,
    reconnectDelayMs: 0,
    requestTimeoutMs: 20,
    now: () => new Date('2026-12-01T00:00:00.000Z'),
  });
  const received: Message[] = [];
  transport.onMessage((message) => {
    received.push(message);
  });
  await transport.start();
  socket.emit('message', {
    data: JSON.stringify({
      ...privateEvent,
      message: [
        { type: 'reply', data: { id: '9001' } },
        { type: 'text', data: { text: '这是啥' } },
      ],
    }),
  });
  for (let i = 0; i < 20 && received.length === 0; i += 1) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(received[0]?.text, '这是啥');
  await transport.stop();
});

test('正在输入：私聊发 set_input_status，群聊跳过', async () => {
  const socket = new FakeSocket();
  const transport = new OneBotTransport({
    url: 'ws://127.0.0.1:3001',
    createSocket: () => socket,
    reconnectDelayMs: 0,
    requestTimeoutMs: 30,
    now: () => new Date('2026-12-01T00:00:00.000Z'),
  });
  await transport.start();

  await transport.setTyping('1000000001', 'private', true);
  const started = socket.sent.find((frame) => frame.includes('set_input_status'));
  assert.ok(started !== undefined, '私聊应该发 set_input_status');
  assert.ok(started.includes('"event_type":1'));
  assert.ok(started.includes('1000000001'));

  await transport.setTyping('1000000001', 'private', false);
  const stopped = socket.sent.filter((frame) => frame.includes('set_input_status')).at(-1);
  assert.ok(stopped?.includes('"event_type":2'));

  const before = socket.sent.length;
  await transport.setTyping('1000000003', 'group', true);
  assert.equal(socket.sent.length, before, '群聊不该白发这个动作');

  await transport.stop();
});
