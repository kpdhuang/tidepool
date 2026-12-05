import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readSilenceStats, SilenceOutcomeTracker } from '../src/app/silence-outcome.js';

test('沉默后：被 @ 追问算 followedUp，并落盘', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-silence-'));
  const file = join(dir, 'silence.jsonl');
  let now = Date.parse('2026-12-06T12:00:00+08:00');
  const tracker = new SilenceOutcomeTracker({ clock: { now: () => new Date(now) }, file, windowMs: 10 * 60_000 });
  tracker.recordSilence({ chatId: 'g1', chatType: 'group', reason: 'peak-mention-only', source: 'policy', text: '有人吗' });
  now += 60_000;
  await tracker.observe('g1', '鱼鱼你说话啊', 1);

  const lines = (await readFile(file, 'utf8')).trim().split('\n');
  const record = JSON.parse(lines[0] ?? '{}') as { followedUp?: boolean; mentioned?: boolean };
  assert.equal(record.followedUp, true);
  assert.equal(record.mentioned, true);

  const stats = await readSilenceStats(file, new Date(now));
  assert.deepEqual(stats, { total: 1, followedUp: 1, mentioned: 1 });
  await rm(dir, { recursive: true, force: true });
});

test('沉默后：窗口过了没人追问，算没被追问', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-silence2-'));
  const file = join(dir, 'silence.jsonl');
  let now = Date.parse('2026-12-06T12:00:00+08:00');
  const tracker = new SilenceOutcomeTracker({ clock: { now: () => new Date(now) }, file, windowMs: 60_000 });
  tracker.recordSilence({ chatId: 'g1', chatType: 'group', reason: 'quiet-hours', source: 'schedule', text: '在吗' });
  now += 120_000;
  await tracker.sweep();
  const record = JSON.parse((await readFile(file, 'utf8')).trim()) as { followedUp?: boolean };
  assert.equal(record.followedUp, false);
  await rm(dir, { recursive: true, force: true });
});
