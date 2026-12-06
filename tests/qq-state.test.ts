import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readQqState, resolveQqState } from '../src/app/qq-state.js';

const now = new Date('2026-12-06T08:00:00.000Z').getTime();

test('QQ 状态：连上优先 logged-in', () => {
  assert.equal(resolveQqState({ connected: true, loginNeeded: true, risk: true, now }).state, 'logged-in');
});

test('QQ 状态：风控优先于扫码/冷却', () => {
  assert.equal(
    resolveQqState({ connected: false, loginNeeded: true, risk: true, now, kickedAt: now - 60_000 }).state,
    'risk',
  );
});

test('QQ 状态：刚被踢进入 6 小时冷却', () => {
  const snapshot = resolveQqState({ connected: false, loginNeeded: true, risk: false, now, kickedAt: now - 60_000 });
  assert.equal(snapshot.state, 'cooling');
  assert.equal(snapshot.cooldownUntil, now - 60_000 + 6 * 3_600_000);
});

test('QQ 状态：冷却过期后回到 qr-pending', () => {
  const snapshot = resolveQqState({
    connected: false,
    loginNeeded: true,
    risk: false,
    now,
    kickedAt: now - 7 * 3_600_000,
  });
  assert.equal(snapshot.state, 'qr-pending');
  assert.equal(snapshot.cooldownUntil, undefined);
});

test('QQ 状态：没有二维码也没有连接是 offline', () => {
  assert.equal(resolveQqState({ connected: false, loginNeeded: false, risk: false, now }).state, 'offline');
});

test('readQqState 读取状态文件', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'tidepool-qstate-'));
  await mkdir(join(dir, 'data'), { recursive: true });
  await writeFile(join(dir, 'data', 'qq-state.json'), JSON.stringify({ state: 'cooling', at: new Date(now).toISOString(), cooldownUntil: now + 1000 }));
  const snapshot = await readQqState(dir);
  assert.equal(snapshot?.state, 'cooling');
  assert.equal(snapshot?.cooldownUntil, now + 1000);
});
