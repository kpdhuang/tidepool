import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  DEFAULT_MEMORY_MODE,
  parseMemoryMode,
  readMemoryMode,
  writeMemoryMode,
} from '../src/app/memory-mode.js';

test('记忆模式：默认聊天模式', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-mode-'));
  assert.equal(await readMemoryMode(join(dir, 'missing.json')), DEFAULT_MEMORY_MODE);
  assert.equal(DEFAULT_MEMORY_MODE, 'chat');
});

test('记忆模式：写入后能读回，坏文件回默认', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-mode-'));
  const file = join(dir, 'memory-mode.json');
  await writeMemoryMode(file, 'safe');
  assert.equal(await readMemoryMode(file), 'safe');
  await writeMemoryMode(file, 'chat');
  assert.equal(await readMemoryMode(file), 'chat');

  await writeFile(file, '{坏掉');
  assert.equal(await readMemoryMode(file), 'chat');
});

test('记忆模式：未知值不认', () => {
  assert.equal(parseMemoryMode('safe'), 'safe');
  assert.equal(parseMemoryMode('chat'), 'chat');
  assert.equal(parseMemoryMode('public'), undefined);
  assert.equal(parseMemoryMode(1), undefined);
});
