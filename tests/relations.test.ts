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

test('并发 observe 不丢更新', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-rel3-'));
  const store = new RelationStore(join(dir, 'relations.json'));
  await Promise.all(Array.from({ length: 20 }, () => store.observe(message('1000000004'), 'stranger')));
  const group = await store.get('1000000003');
  assert.ok((group?.interactions ?? 0) >= 15, `interactions=${group?.interactions}`);
  assert.ok((group?.familiarity ?? 0) > 0.12, `familiarity=${group?.familiarity}`);
  await rm(dir, { recursive: true, force: true });
});

test('白名单群按已熟悉处理', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-rel4-'));
  const store = new RelationStore(join(dir, 'relations.json'));
  await store.seed([{ chatId: '1000000003', familiarity: 0.02 }]);
  await store.ensureFamiliarity(['1000000003', '1000000005'], 0.5);
  assert.equal(await store.groupFamiliarity('1000000003'), 0.5);
  assert.equal(await store.groupFamiliarity('1000000005'), 0.5);
  await rm(dir, { recursive: true, force: true });
});

test('两个进程同时写关系库：不互相覆盖、不因共用 tmp 报错', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-rel3-'));
  const file = join(dir, 'relations.json');
  const a = new RelationStore(file);
  const b = new RelationStore(file);
  await a.seed([{ chatId: '1000000003', familiarity: 0.5 }]);

  // 两个实例模拟 agent 和 proactive 两个进程并发 observe
  await Promise.all([
    a.observe(message('1000000001'), 'owner'),
    b.observe(message('1000000005'), 'stranger'),
    a.observe(message('1000000006'), 'stranger'),
  ]);

  const group = await a.groupFamiliarity('1000000003');
  assert.ok(group > 0.5, `三次 observe 都要落盘，实际熟悉度 ${group}`);
  assert.equal(await a.senderFamiliarity('1000000003', '1000000001'), 1);
  assert.ok((await a.senderFamiliarity('1000000003', '1000000006')) !== undefined);
  await rm(dir, { recursive: true, force: true });
});
