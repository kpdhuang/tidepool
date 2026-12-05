import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { archiveEvents } from '../src/app/event-archive.js';

function event(at: string): string {
  return JSON.stringify({ v: 1, at, type: 'turn', chatId: 'c' });
}

test('把旧事件挪进按月归档，新的留在原地', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-events-'));
  const file = join(dir, 'events.jsonl');
  const now = new Date('2026-12-01T00:00:00.000Z');
  await writeFile(
    file,
    [
      event('2026-10-05T00:00:00.000Z'),
      event('2026-10-06T00:00:00.000Z'),
      event('2026-11-30T00:00:00.000Z'),
      '',
    ].join('\n'),
  );

  const result = await archiveEvents(file, { keepDays: 30, now });
  assert.equal(result.archived, 2);
  assert.equal(result.kept, 1);

  const live = (await readFile(file, 'utf8')).trim().split('\n');
  assert.equal(live.length, 1);
  assert.ok(live[0]?.includes('2026-11-30'));

  const archived = (await readFile(join(dir, 'events-archive', 'events-2026-10.jsonl'), 'utf8'))
    .trim()
    .split('\n');
  assert.equal(archived.length, 2);

  // 再跑一次不应该变
  const again = await archiveEvents(file, { keepDays: 30, now });
  assert.equal(again.archived, 0);
  assert.equal(again.kept, 1);
});

test('全是新事件就不动文件', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-events-'));
  const file = join(dir, 'events.jsonl');
  const body = `${event('2026-11-30T00:00:00.000Z')}\n`;
  await writeFile(file, body);
  const result = await archiveEvents(file, { keepDays: 30, now: new Date('2026-12-01T00:00:00.000Z') });
  assert.equal(result.archived, 0);
  assert.equal(await readFile(file, 'utf8'), body);
});

test('文件不存在时什么都不做', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-events-'));
  const result = await archiveEvents(join(dir, 'nope.jsonl'));
  assert.deepEqual(result, { kept: 0, archived: 0, dropped: 0 });
});

test('坏行被丢掉，但不影响其它事件', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-events-'));
  const file = join(dir, 'events.jsonl');
  await writeFile(file, `${event('2026-09-01T00:00:00.000Z')}\n这不是 json\n`);
  const result = await archiveEvents(file, { keepDays: 30, now: new Date('2026-12-01T00:00:00.000Z') });
  assert.equal(result.archived, 1);
  assert.equal(result.dropped, 1);
});
