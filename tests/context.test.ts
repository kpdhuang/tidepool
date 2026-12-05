import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DefaultContextBuilder } from '../src/app/default-context.js';
import type { Persona } from '../src/persona/types.js';

const persona: Persona = {
  id: 't',
  name: '这个群友',
  invariants: ['你是这个群友。'],
  modes: { companion: '群聊', assistant: '私聊', visitor: '访客' },
};

function build(now: string): string {
  const builder = new DefaultContextBuilder({ persona, memoryLimit: 1, budgetChars: 2000 });
  const messages = builder.build({
    message: {
      v: 1,
      id: 'm',
      channel: 'mock',
      chatType: 'private',
      chatId: 'c',
      senderId: '1000000001',
      text: '在吗',
      mentions: [],
      at: now,
    },
    capability: 'L2',
    memories: [],
    now: new Date(now),
  });
  return messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
}

test('工作日上班时间会加一句提示', () => {
  // 2026-12-01 是周二，北京时间 10:00
  assert.ok(build('2026-12-01T02:00:00.000Z').includes('上班时间'));
});

test('周末晚上不加', () => {
  // 2026-12-05 是周六，北京时间 20:00
  assert.ok(!build('2026-12-05T12:00:00.000Z').includes('上班时间'));
});


test('稳定前缀：时间/记忆变化不影响第一条 system', () => {
  const builder = new DefaultContextBuilder({ persona, memoryLimit: 3, budgetChars: 2000 });
  const make = (now: string, memory: string) => builder.build({
    message: {
      v: 1,
      id: 'm',
      channel: 'mock',
      chatType: 'private',
      chatId: 'c',
      senderId: '1000000001',
      text: '在吗',
      mentions: [],
      at: now,
    },
    capability: 'L2',
    memories: [{ v: 1, id: 'x', text: memory, kind: 'episode', tags: [], weight: 0.5, source: 't', status: 'active', createdAt: now, updatedAt: now }],
    now: new Date(now),
  });
  const first = make('2026-12-01T02:00:00.000Z', '今天有点累');
  const second = make('2026-12-05T12:00:00.000Z', '周末想看猫');
  assert.equal(first[0]?.content, second[0]?.content);
  assert.notEqual(first[1]?.content, second[1]?.content);
});

test('时间给到钟点，不只是「晚上」', () => {
  // 2026-12-01 北京时间 18:09
  const text = build('2026-12-01T10:09:00.000Z');
  assert.ok(text.includes('12月1日'), text);
  assert.ok(text.includes('18:09'), text);
});

test('群聊记录：她没回过的消息也要在上下文里', () => {
  const builder = new DefaultContextBuilder({ persona, memoryLimit: 1, budgetChars: 2000 });
  const messages = builder.build({
    message: {
      v: 1,
      id: 'm3',
      channel: 'mock',
      chatType: 'group',
      chatId: '1000000003',
      senderId: '1000000001',
      text: '一加一等于几',
      mentions: [],
      at: '2026-12-01T10:10:33.000Z',
    },
    capability: 'L0',
    memories: [],
    transcript: [
      { id: 'm1', at: Date.parse('2026-12-01T10:09:57.000Z'), who: '群友', text: '你怎么这么凶' },
      { id: 'm2', at: Date.parse('2026-12-01T10:10:21.000Z'), self: true, text: '干嘛哭啊你' },
      { id: 'm3', at: Date.parse('2026-12-01T10:10:33.000Z'), who: '群友', text: '一加一等于几' },
    ],
    now: new Date('2026-12-01T10:10:33.000Z'),
  });
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
  assert.ok(system.includes('群里最近的消息'), system);
  assert.ok(system.includes('18:09 群友：你怎么这么凶'), system);
  assert.ok(system.includes('18:10 你：干嘛哭啊你'), system);
});

test('群聊记录太多时从最新的往回留', () => {
  const builder = new DefaultContextBuilder({ persona, memoryLimit: 1, budgetChars: 2000 });
  const transcript = Array.from({ length: 40 }, (_, index) => ({
    id: `x${index}`,
    at: Date.parse('2026-12-01T10:00:00.000Z') + index * 1000,
    who: '群友',
    text: `第${index}句`.padEnd(60, '啊'),
  }));
  transcript.push({
    id: 'last',
    at: Date.parse('2026-12-01T10:00:40.000Z'),
    who: '群友',
    text: '最后一句',
  });
  const messages = builder.build({
    message: {
      v: 1,
      id: 'cur',
      channel: 'mock',
      chatType: 'group',
      chatId: 'g',
      senderId: '1000000001',
      text: '接着说',
      mentions: [],
      at: '2026-12-01T10:00:41.000Z',
    },
    capability: 'L0',
    memories: [],
    transcript,
    now: new Date('2026-12-01T10:00:41.000Z'),
  });
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
  assert.ok(system.includes('最后一句'), system);
  assert.ok(!system.includes('第0句'), '最旧的该被丢掉');
  assert.ok(system.length < 6000, `别把上下文撑爆：${system.length}`);
});

test('私聊的短期记录：说话人写「主人」，不念 QQ 号', () => {
  const builder = new DefaultContextBuilder({ persona, memoryLimit: 1, budgetChars: 2000 });
  const messages = builder.build({
    message: {
      v: 1,
      id: 'p2',
      channel: 'mock',
      chatType: 'private',
      chatId: '1000000001',
      senderId: '1000000001',
      text: '?\n问你怎么不回',
      mentions: [],
      at: '2026-12-01T10:10:33.000Z',
    },
    capability: 'L2',
    memories: [],
    transcript: [
      { id: 'p1', at: Date.parse('2026-12-01T10:10:21.000Z'), who: '1000000001', text: '在吗' },
      { id: 'p2', at: Date.parse('2026-12-01T10:10:33.000Z'), who: '1000000001', text: '?' },
    ],
    now: new Date('2026-12-01T10:10:33.000Z'),
  });
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
  assert.ok(system.includes('你们和群里最近说的话'), system);
  assert.ok(system.includes('18:10 主人：在吗'), system);
  assert.ok(!system.includes('1000000001：'), '记录里不该用 QQ 号当名字');
});

test('身体在场摘要会进系统提示', () => {
  const builder = new DefaultContextBuilder({ persona, memoryLimit: 1, budgetChars: 2000 });
  const messages = builder.build({
    message: {
      v: 1,
      id: 'm',
      channel: 'mock',
      chatType: 'private',
      chatId: 'c',
      senderId: '1000000001',
      text: '在吗',
      mentions: [],
      at: '2026-12-06T12:00:00.000Z',
    },
    capability: 'L2',
    memories: [],
    bodySummary: 'mock，电量 80%，位置 (0.0, 0.0)',
    now: new Date('2026-12-06T12:00:00.000Z'),
  });
  const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
  assert.ok(system.includes('身体：mock，电量 80%'));
});
