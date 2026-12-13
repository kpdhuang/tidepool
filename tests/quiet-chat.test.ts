import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { DEFAULT_QUIET_CHAT, parseQuietChat, readQuietChat, writeQuietChat } from '../src/app/quiet-chat.js';

test('沉默时段开关：默认关闭', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-quiet-'));
  assert.equal(await readQuietChat(join(dir, 'missing.json')), DEFAULT_QUIET_CHAT);
  assert.equal(DEFAULT_QUIET_CHAT, false);
});

test('沉默时段开关：写入后能读回，坏文件回默认', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-quiet-'));
  const file = join(dir, 'quiet-chat.json');
  await writeQuietChat(file, true);
  assert.equal(await readQuietChat(file), true);
  await writeQuietChat(file, false);
  assert.equal(await readQuietChat(file), false);

  await writeFile(file, '{坏掉');
  assert.equal(await readQuietChat(file), false);
});

test('沉默时段开关：只认布尔值', () => {
  assert.equal(parseQuietChat(true), true);
  assert.equal(parseQuietChat(false), false);
  assert.equal(parseQuietChat('true'), undefined);
  assert.equal(parseQuietChat(1), undefined);
});
