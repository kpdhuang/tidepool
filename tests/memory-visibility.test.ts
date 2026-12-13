import assert from 'node:assert/strict';
import { test } from 'node:test';
import { visibleForChannel, visibleForRole, visibleMemories } from '../src/app/memory-visibility.js';
import type { MemoryRecord } from '../src/core/types.js';

function record(tags: string[], id = tags.join(',')): MemoryRecord {
  return {
    v: 1,
    id,
    text: id,
    kind: 'episode',
    tags,
    weight: 0.5,
    source: 'test',
    status: 'active',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  };
}

const privateNote = record(['owner', 'chat:1000000001', 'auto'], '私聊');
const groupNote = record(['group', 'chat:1000000003', 'auto'], '群里');
const sharedNote = record(['shared', 'from:1000000003'], '群事实');
const manualNote = record(['owner', 'manual'], '!remember');

test('群聊只看到群来源和已共享的记忆', () => {
  const visible = visibleMemories([privateNote, groupNote, sharedNote, manualNote], 'group');
  assert.deepEqual(visible.map((r) => r.id), ['群里', '群事实']);
});

test('私聊能看到全部（包括群里的）', () => {
  const visible = visibleMemories([privateNote, groupNote, sharedNote, manualNote], 'private');
  assert.equal(visible.length, 4);
});


test('管理员看不到主人的私密记忆，但能看到共享和自己的', () => {
  const own = record(['admin', 'chat:2002'], '管理员聊过');
  const visible = visibleForRole([privateNote, groupNote, sharedNote, own], 'private', 'admin', '2002');
  assert.deepEqual(visible.map((r) => r.id).sort(), ['群事实', '群里', '管理员聊过'].sort());
  assert.ok(!visible.some((r) => r.id === '私聊'));
});

test('陌生人只看到共享', () => {
  const visible = visibleForRole([privateNote, groupNote, sharedNote], 'private', 'stranger', '3003');
  assert.deepEqual(visible.map((r) => r.id), ['群事实']);
});

test('通道隔离：私聊不读群记忆，群不读私聊记忆', () => {
  const privateNote = record(['owner', 'private', 'chat:1001', 'auto'], '私聊');
  const groupNote = record(['group', 'chat:2002', 'auto'], '群里的');
  const shared = record(['shared'], '共享');
  const privateView = visibleForChannel([privateNote, groupNote, shared], { chatType: 'private', chatId: '1001' }, 'owner');
  assert.ok(privateView.some((r) => r.id === '私聊'));
  assert.ok(!privateView.some((r) => r.id === '群里的'));
  const groupView = visibleForChannel([privateNote, groupNote, shared], { chatType: 'group', chatId: '2002' }, 'owner');
  assert.ok(groupView.some((r) => r.id === '群里的'));
  assert.ok(!groupView.some((r) => r.id === '私聊'));
});

test('历史群的记忆只在那一个群可见，不进私聊', () => {
  const legacy = record(['owner', 'qq', 'initial', 'group:1000000003'], '旧群记忆');
  const inGroup = visibleForChannel([legacy], { chatType: 'group', chatId: '1000000003' }, 'owner');
  assert.equal(inGroup.length, 1);
  const otherGroup = visibleForChannel([legacy], { chatType: 'group', chatId: '1000000004' }, 'owner');
  assert.equal(otherGroup.length, 0);
  const privateView = visibleForChannel([legacy], { chatType: 'private', chatId: '1000000001' }, 'owner');
  assert.equal(privateView.length, 0);
  const ownerFact = record(['owner', 'reflection'], '主人的偏好');
  assert.equal(visibleForChannel([ownerFact], { chatType: 'private', chatId: '1000000001' }, 'owner').length, 1);
});

test('聊天模式：群聊也能读到私聊来源的记忆（双向互通）', () => {
  const privateNote = record(['owner', 'private', 'chat:1001', 'auto'], '私聊');
  const groupNote = record(['group', 'chat:2002', 'auto'], '群里的');
  const groupView = visibleForChannel(
    [privateNote, groupNote],
    { chatType: 'group', chatId: '2002' },
    'owner',
    true,
  );
  assert.deepEqual(groupView.map((r) => r.id).sort(), ['群里的', '私聊'].sort());
});
