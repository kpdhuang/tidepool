import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { ConversationLog } from '../src/app/conversation-log.js';
import { RecentStore } from '../src/app/recent-store.js';
import type { Message } from '../src/core/types.js';

const owner = '1000000001';
const identity = { ownerIds: [owner] };

class StepClock {
  constructor(private value = Date.parse('2026-12-01T00:00:00.000Z')) {}
  now(): Date {
    return new Date(this.value);
  }
  advance(ms: number): void {
    this.value += ms;
  }
}

function message(partial: Partial<Message> = {}): Message {
  return {
    v: 1,
    id: 'm1',
    channel: 'mock',
    chatType: 'group',
    chatId: 'g',
    senderId: '111',
    senderName: '名乃',
    text: '今天好热',
    mentions: [],
    at: '2026-12-01T00:00:00.000Z',
    ...partial,
  };
}

test('群消息、图片、语音都会留下记录', () => {
  const log = new ConversationLog({ clock: new StepClock(), identity });
  log.appendIncoming(message({ id: 'a', text: '今天好热' }));
  log.appendIncoming(message({ id: 'b', text: '', images: [{ url: 'u' }] }));
  log.appendIncoming(message({ id: 'c', text: '', voices: [{ url: 'v' }] }));
  assert.deepEqual(
    log.linesOf('g').map((line) => line.text),
    ['今天好热', '[图片]', '[语音]'],
  );
  assert.equal(log.linesOf('g')[0]?.who, '名乃');
});

test('陌生人私聊不记，她自己的话记成 self', () => {
  const log = new ConversationLog({ clock: new StepClock(), identity });
  log.appendIncoming(message({ chatType: 'private', chatId: '999', senderId: '999', text: '推广' }));
  assert.equal(log.linesOf('999').length, 0);
  log.appendSelf(message({ chatId: 'g' }), '热就开空调');
  assert.equal(log.linesOf('g')[0]?.self, true);
});

test('超过 TTL 的旧记录会被丢掉', () => {
  const clock = new StepClock();
  const log = new ConversationLog({ clock, identity, ttlMs: 60_000 });
  log.appendIncoming(message({ id: 'old', text: '很早的话' }));
  clock.advance(120_000);
  log.appendIncoming(message({ id: 'new', text: '刚说的话' }));
  assert.deepEqual(log.linesOf('g').map((line) => line.text), ['刚说的话']);
});

test('同一条消息重复投递只算一次', () => {
  const log = new ConversationLog({ clock: new StepClock(), identity });
  assert.equal(log.isDuplicate(message({ id: 'x' })), false);
  assert.equal(log.isDuplicate(message({ id: 'x' })), true);
});

test('落盘后换一个实例能接上', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-log-'));
  const store = new RecentStore({ dir });
  const clock = new StepClock();

  const first = new ConversationLog({ clock, identity, store });
  await first.hydrate('g');
  first.appendIncoming(message({ id: 'a', text: '记住这句' }));
  await first.flush();

  const second = new ConversationLog({ clock, identity, store });
  await second.hydrate('g');
  assert.deepEqual(second.linesOf('g').map((line) => line.text), ['记住这句']);
});

test('私聊能拿到群里最近其他群友说的话', () => {
  const log = new ConversationLog({ clock: new StepClock(), identity });
  log.appendIncoming(message({ id: 'g1', chatId: 'g1', text: '群里的话' }));
  log.appendSelf(message({ chatId: 'g1' }), '她自己在群里说的');
  log.appendIncoming(message({ id: 'p1', chatType: 'private', chatId: owner, senderId: owner, text: '私聊的话' }));
  log.appendIncoming(message({ id: 'g2', chatId: 'g2', text: '另一个群' }));

  const group = log.groupLines();
  assert.deepEqual(group.map((line) => line.text), ['群里的话', '另一个群']);
  assert.ok(group.every((line) => line.self !== true));
  assert.ok(!group.some((line) => line.text === '私聊的话'));
});

test('重启后私聊仍能读回群里的短期记录', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-log-'));
  const store = new RecentStore({ dir });
  const clock = new StepClock();

  const first = new ConversationLog({ clock, identity, store });
  await first.hydrate('g1', 'group');
  first.appendIncoming(message({ id: 'a', chatId: 'g1', text: '群里的旧话' }));
  await first.flush();

  const second = new ConversationLog({ clock, identity, store });
  await second.hydrate('g1', 'group');
  assert.deepEqual(second.groupLines().map((line) => line.text), ['群里的旧话']);
});

test('别的进程刚说的话，下一次 hydrate 能看见，而且不会被覆盖', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-log-'));
  const clock = new StepClock();
  const store = new RecentStore({ dir });
  const log = new ConversationLog({ clock, identity, store });

  await log.hydrate(owner, 'private');
  log.appendIncoming(message({ id: 'a', chatType: 'private', chatId: owner, senderId: owner, text: '在吗' }));
  await log.flush();

  // proactive CLI 是另一个进程，往同一个文件里写了一句主动消息
  clock.advance(1_000);
  const proactiveSide = new RecentStore({ dir });
  await proactiveSide.merge(owner, [{ at: clock.now().getTime(), self: true, text: '在看伊莫S2实机' }]);

  // 下一条消息进来时会重新读盘——这句必须出现在上下文里
  await log.hydrate(owner, 'private');
  assert.deepEqual(
    log.linesOf(owner).map((line) => line.text),
    ['在吗', '在看伊莫S2实机'],
  );

  // 再回一句，落盘也不能把 proactive 那行盖掉
  clock.advance(1_000);
  log.appendIncoming(message({ id: 'b', chatType: 'private', chatId: owner, senderId: owner, text: '这是啥' }));
  await log.flush();

  const reopened = new ConversationLog({ clock, identity, store });
  await reopened.hydrate(owner, 'private');
  assert.deepEqual(
    reopened.linesOf(owner).map((line) => line.text),
    ['在吗', '在看伊莫S2实机', '这是啥'],
  );
});
