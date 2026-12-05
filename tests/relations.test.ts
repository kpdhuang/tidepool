import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { RelationStore } from '../src/app/relations.js';
import type { Message } from '../src/core/types.js';

function message(senderId: string, chatId = '1000000003', chatType: 'group' | 'private' = 'group'): Message {
  return { v: 1, id: `m${senderId}`, channel: 'mock', chatType, chatId, senderId, text: 'hi', mentions: [], at: new Date().toISOString() };
}

test('关系库：seed / 主人 / 陌生人 / 群熟悉度', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-rel-'));
  const store = new RelationStore(join(dir, 'relations.json'));
  await store.seed([{ chatId: '1000000003', familiarity: 0.5 }]);
  assert.equal(await store.groupFamiliarity('1000000003'), 0.5);

  await store.observe(message('1000000001'), 'owner');
  assert.equal(await store.senderFamiliarity('1000000003', '1000000001'), 1);

  await store.observe(message('1000000004'), 'stranger');
  const stranger = await store.senderFamiliarity('1000000003', '1000000004');
  assert.ok(stranger > 0 && stranger < 0.2, `陌生人熟悉度应较低：${stranger}`);
  assert.ok((await store.groupFamiliarity('1000000003')) > 0.5);

  await rm(dir, { recursive: true, force: true });
});

test('沉默后悔率：被追问比例写回关系库', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-rel2-'));
  const store = new RelationStore(join(dir, 'relations.json'));
  await store.noteSilenceOutcome('1000000003', true);
  await store.noteSilenceOutcome('1000000003', false);
  assert.equal(await store.silenceRegret('1000000003'), 0.5);
  await store.noteSilenceOutcome('1000000003', true);
  assert.equal(await store.silenceRegret('1000000003'), 0.667);
  await rm(dir, { recursive: true, force: true });
});
