import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { SEND_BACKOFF_MS, isSendCooling, readSendHealth, recordSendFailure, recordSendSuccess } from '../src/app/send-health.js';

test('连续失败逐级退避，成功清零', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'health-'));
  const path = join(dir, 'send-health.json');
  const now = 1_000_000;

  assert.equal(await isSendCooling(path, now), false);
  await recordSendFailure(path, now);
  assert.equal((await readSendHealth(path)).failures, 1);
  assert.equal(await isSendCooling(path, now + SEND_BACKOFF_MS[0] - 1), true);
  assert.equal(await isSendCooling(path, now + SEND_BACKOFF_MS[0] + 1), false);

  await recordSendFailure(path, now);
  await recordSendFailure(path, now);
  const third = await recordSendFailure(path, now);
  assert.equal(third.failures, 3);
  assert.equal(third.coolUntil, now + SEND_BACKOFF_MS[2]);

  await recordSendSuccess(path);
  assert.deepEqual(await readSendHealth(path), { failures: 0, coolUntil: 0 });
  await rm(dir, { recursive: true, force: true });
});
