import assert from 'node:assert/strict';
import { test } from 'node:test';
import { visibleMemories } from '../src/app/memory-visibility.js';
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
