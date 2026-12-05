import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadPanelToken } from '../src/app/panel-token.js';

test('没有 token 就生成一个 600 的', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-panel-'));
  const token = await loadPanelToken(dir);
  assert.equal(token.length, 48);
  const file = join(dir, 'data', 'panel-token');
  assert.equal((await readFile(file, 'utf8')).trim(), token);
  assert.equal((await stat(file)).mode & 0o777, 0o600);
});

test('已有 token 就复用，不重写', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-panel-'));
  const first = await loadPanelToken(dir);
  const second = await loadPanelToken(dir);
  assert.equal(second, first);
});

test('太短的 token 重新生成', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-panel-'));
  await mkdir(join(dir, 'data'), { recursive: true });
  await writeFile(join(dir, 'data', 'panel-token'), 'short');
  const fresh = await loadPanelToken(dir);
  assert.ok(fresh.length >= 16);
  assert.notEqual(fresh, 'short');
});
