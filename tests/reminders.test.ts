import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseReminder } from '../src/reminders/parse.js';
import { ReminderStore } from '../src/reminders/store.js';
import { OpsHandler } from '../src/app/ops.js';

const now = new Date('2026-12-01T02:00:00.000Z'); // 北京时间 12/1 10:00 周二

test('解析相对时间、明天、周五、绝对时间', () => {
  assert.equal(parseReminder('10m 喝水', now)?.at.toISOString(), '2026-12-01T02:10:00.000Z');
  assert.equal(parseReminder('明天 9:00 交电费', now)?.at.toISOString(), '2026-12-02T01:00:00.000Z');
  assert.equal(parseReminder('周五 18:00 拿快递', now)?.at.toISOString(), '2026-12-04T10:00:00.000Z');
  assert.equal(parseReminder('2026-12-05 08:30 起床', now)?.at.toISOString(), '2026-12-05T00:30:00.000Z');
  assert.equal(parseReminder('9:30 开会', now)?.at.toISOString(), '2026-12-02T01:30:00.000Z');
  assert.equal(parseReminder('随便说点什么', now), null);
});

test('提醒存储、到期与标记', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-remind-'));
  const store = new ReminderStore(join(dir, 'reminders.json'));
  const overdue = await store.add('已经到点', new Date(now.getTime() - 60_000));
  const soon = await store.add('十分钟内', new Date(now.getTime() + 5 * 60_000));
  await store.add('还早', new Date(now.getTime() + 20 * 60_000));
  const due = await store.due(now);
  assert.deepEqual(due.final.map((r) => r.id), [overdue.id]);
  assert.deepEqual(due.advance.map((r) => r.id), [soon.id]);
  await store.markSent(overdue.id, 'sentAt', now);
  await store.markSent(soon.id, 'advanceSentAt', now);
  const list = await store.list();
  assert.equal(list.length, 2);
  assert.equal(await store.remove(overdue.id), true);
  await rm(dir, { recursive: true, force: true });
});

test('!remind / !reminders / !unremind', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-remind-'));
  const path = join(dir, 'reminders.json');
  const ops = new OpsHandler({ exec: async () => ({ stdout: '', stderr: '' }), remindersPath: path });
  const added = await ops.handle('!remind 10m 喝水');
  assert.equal(added.ok, true);
  const listed = await ops.handle('!reminders');
  assert.ok(listed.text.includes('喝水'));
  const id = /（(r_[^）]+)）/.exec(listed.text)?.[1];
  assert.ok(id);
  assert.equal((await ops.handle(`!unremind ${id}`)).ok, true);
  await rm(dir, { recursive: true, force: true });
});
