import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { acquireInstanceLock } from '../src/app/instance-lock.js';

test('没有锁文件时能拿到锁，release 后文件消失', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-lock-'));
  const file = join(dir, 'tidepool.pid');
  const lock = await acquireInstanceLock(file);
  assert.equal(lock.ok, true);
  assert.equal((await readFile(file, 'utf8')).trim(), String(process.pid));
  if (lock.ok) await lock.release();
  await assert.rejects(readFile(file, 'utf8'));
});

test('已有活着的实例就拒绝启动', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-lock-'));
  const file = join(dir, 'tidepool.pid');
  await writeFile(file, '4242');
  const lock = await acquireInstanceLock(file, { probe: async () => true, pid: 999 });
  assert.deepEqual(lock, { ok: false, pid: 4242 });
});

test('锁文件是死 pid 的就接管', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-lock-'));
  const file = join(dir, 'tidepool.pid');
  await writeFile(file, '4242');
  const lock = await acquireInstanceLock(file, { probe: async () => false, pid: 999 });
  assert.equal(lock.ok, true);
  assert.equal((await readFile(file, 'utf8')).trim(), '999');
});

test('release 不会删掉别人的锁', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-lock-'));
  const file = join(dir, 'tidepool.pid');
  const lock = await acquireInstanceLock(file, { pid: 999 });
  await writeFile(file, '1234');
  if (lock.ok) await lock.release();
  assert.equal((await readFile(file, 'utf8')).trim(), '1234');
});
